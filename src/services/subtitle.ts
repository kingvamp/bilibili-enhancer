/**
 * B 站字幕数据服务：解析播放页目标视频、查询 WBI 字幕列表、拉取字幕 JSON 并转换为 SRT / TXT。
 * 依赖 src/services/wbi.ts 与 src/services/extensionContext.ts，供 src/modules/subtitleDownload.ts 调用。
 */
import { BILIBILI_API } from '../constants';
import { extractBvid } from '../utils/dom';
import { extensionContext } from './extensionContext';
import { getWbiKeys, invalidateWbiKeys, signWbiParams } from './wbi';

export type SubtitleFormat = 'srt' | 'txt';

export interface SubtitleTarget {
    aid: number;
    cid: number;
    bvid?: string;
    epId?: number;
    title: string;
    idTag: string;
    partLabel?: string;
}

export interface SubtitleTrack {
    id: string;
    lan: string;
    lanDoc: string;
    subtitleUrl: string;
    isAi: boolean;
}

export interface SubtitleCue {
    from: number;
    to: number;
    content: string;
}

export interface SubtitleQueryResult {
    target: SubtitleTarget;
    tracks: SubtitleTrack[];
    status: 'ready' | 'empty' | 'login_required' | 'ai_generating';
}

type PlayPageRef =
    | { kind: 'ugc_bvid'; bvid: string; page: number }
    | { kind: 'ugc_aid'; aid: number; page: number }
    | { kind: 'bangumi_ep'; epId: number }
    | { kind: 'bangumi_ss'; seasonId: number };

interface VideoViewResponse {
    code: number;
    message?: string;
    data?: {
        aid?: number;
        bvid?: string;
        cid?: number;
        title?: string;
        pages?: Array<{
            cid?: number;
            page?: number;
            part?: string;
        }>;
    };
}

interface PgcEpisode {
    id?: number;
    aid?: number;
    bvid?: string;
    cid?: number;
    title?: string;
    long_title?: string;
    share_copy?: string;
}

interface PgcSeasonResponse {
    code: number;
    message?: string;
    result?: {
        title?: string;
        episodes?: PgcEpisode[];
        section?: Array<{
            episodes?: PgcEpisode[];
        }>;
    };
}

interface RawSubtitleItem {
    id?: number | string;
    lan?: string;
    lan_doc?: string;
    subtitle_url?: string;
    type?: number;
    ai_status?: number;
}

interface PlayerWbiV2Response {
    code: number;
    message?: string;
    data?: {
        login_mid?: number;
        need_login_subtitle?: boolean;
        subtitle?: {
            subtitles?: RawSubtitleItem[];
        };
    };
}

interface RawSubtitlePayload {
    body?: Array<{
        from?: unknown;
        to?: unknown;
        content?: unknown;
    }>;
}

const VALID_BVID_REGEX = /^BV[a-zA-Z0-9]{10}$/;
const POSITIVE_INT_REGEX = /^[1-9]\d*$/;
const MAX_TITLE_LENGTH = 80;
const MAX_PART_LENGTH = 40;

/** 严格解析分 P 参数，未指定时默认第 1P。 */
function parsePageNumber(raw: string | null): number {
    if (raw === null || raw === '') return 1;
    if (!POSITIVE_INT_REGEX.test(raw)) {
        throw new Error(`分P参数无效：${raw}`);
    }
    return Number(raw);
}

/** 按已知播放页 URL 契约解析当前视频标识，不从易变 DOM 猜测。 */
export function parsePlayPageRef(urlString: string): PlayPageRef | null {
    const parsed = new URL(urlString);
    const { pathname, searchParams } = parsed;

    const epMatch = pathname.match(/^\/bangumi\/play\/ep(\d+)/i);
    if (epMatch) {
        return { kind: 'bangumi_ep', epId: Number(epMatch[1]) };
    }

    const ssMatch = pathname.match(/^\/bangumi\/play\/ss(\d+)/i);
    if (ssMatch) {
        return { kind: 'bangumi_ss', seasonId: Number(ssMatch[1]) };
    }

    const queryBvid = searchParams.get('bvid');
    if (queryBvid && VALID_BVID_REGEX.test(queryBvid)) {
        return { kind: 'ugc_bvid', bvid: queryBvid, page: parsePageNumber(searchParams.get('p')) };
    }

    const pathBvid = extractBvid(pathname);
    if (pathBvid) {
        return { kind: 'ugc_bvid', bvid: pathBvid, page: parsePageNumber(searchParams.get('p')) };
    }

    const avMatch = pathname.match(/^\/video\/av(\d+)/i);
    if (avMatch) {
        return { kind: 'ugc_aid', aid: Number(avMatch[1]), page: parsePageNumber(searchParams.get('p')) };
    }

    // 列表播放页在仅携带 oid 参数时，oid 即为稿件 aid。
    const oid = searchParams.get('oid');
    if (pathname.startsWith('/list/') && oid && POSITIVE_INT_REGEX.test(oid)) {
        return { kind: 'ugc_aid', aid: Number(oid), page: parsePageNumber(searchParams.get('p')) };
    }

    return null;
}

/** 生成用于区分当前播放视频与分 P 的稳定标识键，忽略无关查询参数与锚点。 */
export function getPlayPageTargetKey(urlString: string): string | null {
    try {
        const ref = parsePlayPageRef(urlString);
        if (!ref) return null;
        switch (ref.kind) {
            case 'ugc_bvid': return `ugc_bvid:${ref.bvid}:${ref.page}`;
            case 'ugc_aid': return `ugc_aid:${ref.aid}:${ref.page}`;
            case 'bangumi_ep': return `bangumi_ep:${ref.epId}`;
            case 'bangumi_ss': return `bangumi_ss:${ref.seasonId}`;
        }
    } catch {
        return null;
    }
}

/** 统一请求并校验 JSON 响应，显式识别 HTTP 412 与风控 HTML 页面。 */
async function fetchJsonChecked<T>(url: string, credentials: RequestCredentials, label: string): Promise<T> {
    extensionContext.assertActive();
    const response = await fetch(url, { credentials, signal: extensionContext.signal });
    if (response.status === 412) {
        throw new Error(`${label}触发风控（HTTP 412）`);
    }
    const text = await response.text();
    extensionContext.assertActive();

    let data: T;
    try {
        data = JSON.parse(text) as T;
    } catch {
        if (text.includes('<!DOCTYPE html>') || text.includes('<html')) {
            throw new Error(`${label}触发风控拦截，请稍后重试`);
        }
        if (!response.ok) {
            throw new Error(`${label}失败：HTTP ${response.status}`);
        }
        throw new Error(`${label}响应不是有效 JSON`);
    }

    if (!response.ok) {
        throw new Error(`${label}失败：HTTP ${response.status}`);
    }
    return data;
}

/** 校验并规范化字幕 CDN 链接，拒绝非 B 站/hdslb 域名地址。 */
export function normalizeSubtitleUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (!trimmed) throw new Error('字幕下载地址为空');

    const withProtocol = trimmed.startsWith('//')
        ? `https:${trimmed}`
        : trimmed.startsWith('http://')
            ? `https://${trimmed.slice('http://'.length)}`
            : trimmed;

    let parsed: URL;
    try {
        parsed = new URL(withProtocol);
    } catch {
        throw new Error(`字幕下载地址格式无效：${trimmed}`);
    }

    const host = parsed.hostname.toLowerCase();
    const isAllowed = parsed.protocol === 'https:' && BILIBILI_API.SUBTITLE_ALLOWED_HOSTS.some(
        domain => host === domain || host.endsWith(`.${domain}`)
    );
    if (!isAllowed) {
        throw new Error(`字幕下载地址域名不受信任：${parsed.hostname}`);
    }
    return parsed.toString();
}

/** 解析普通视频及列表播放页的当前分 P 元数据。 */
async function resolveUgcTarget(ref: Extract<PlayPageRef, { kind: 'ugc_bvid' | 'ugc_aid' }>): Promise<SubtitleTarget> {
    const query = ref.kind === 'ugc_bvid'
        ? `bvid=${encodeURIComponent(ref.bvid)}`
        : `aid=${ref.aid}`;
    const result = await fetchJsonChecked<VideoViewResponse>(
        `${BILIBILI_API.VIDEO_VIEW}?${query}`,
        'include',
        '获取视频信息'
    );
    if (result.code !== 0 || !result.data) {
        throw new Error(result.message || `获取视频信息失败（code: ${result.code}）`);
    }

    const { aid, bvid, cid: defaultCid, title, pages } = result.data;
    if (!aid || !Number.isSafeInteger(aid)) {
        throw new Error('视频信息缺少有效 AID');
    }

    let targetCid: number | undefined;
    let partLabel: string | undefined;
    if (Array.isArray(pages) && pages.length > 0) {
        const matched = pages.find(item => item.page === ref.page);
        if (!matched || !matched.cid) {
            throw new Error(`未找到第 ${ref.page}P 视频信息`);
        }
        targetCid = matched.cid;
        if (pages.length > 1) {
            const partName = matched.part?.trim();
            partLabel = partName ? `P${ref.page}_${partName}` : `P${ref.page}`;
        }
    } else if (ref.page === 1 && defaultCid) {
        targetCid = defaultCid;
    } else {
        throw new Error(`未找到第 ${ref.page}P 视频信息`);
    }

    return {
        aid,
        cid: targetCid,
        bvid: bvid || (ref.kind === 'ugc_bvid' ? ref.bvid : undefined),
        title: title?.trim() || bvid || `av${aid}`,
        idTag: bvid || `av${aid}`,
        partLabel
    };
}

/** 解析番剧/影视播放页的当前剧集元数据。 */
async function resolveBangumiTarget(ref: Extract<PlayPageRef, { kind: 'bangumi_ep' | 'bangumi_ss' }>): Promise<SubtitleTarget> {
    const query = ref.kind === 'bangumi_ep'
        ? `ep_id=${ref.epId}`
        : `season_id=${ref.seasonId}`;
    const result = await fetchJsonChecked<PgcSeasonResponse>(
        `${BILIBILI_API.PGC_SEASON}?${query}`,
        'include',
        '获取剧集信息'
    );
    if (result.code !== 0 || !result.result) {
        throw new Error(result.message || `获取剧集信息失败（code: ${result.code}）`);
    }

    const season = result.result;
    const mainEpisodes = Array.isArray(season.episodes) ? season.episodes : [];
    const extraEpisodes = Array.isArray(season.section)
        ? season.section.flatMap(section => (Array.isArray(section.episodes) ? section.episodes : []))
        : [];
    const allEpisodes = [...mainEpisodes, ...extraEpisodes];

    const episode = ref.kind === 'bangumi_ep'
        ? allEpisodes.find(item => item.id === ref.epId)
        : mainEpisodes[0];
    if (!episode || !episode.aid || !episode.cid || !episode.id) {
        throw new Error('未找到当前播放剧集的元数据');
    }

    const epTitleParts = [episode.title?.trim(), episode.long_title?.trim()].filter(Boolean);
    const partLabel = epTitleParts.length > 0 ? epTitleParts.join('_') : undefined;
    return {
        aid: episode.aid,
        cid: episode.cid,
        bvid: episode.bvid || undefined,
        epId: episode.id,
        title: season.title?.trim() || episode.share_copy?.trim() || `ep${episode.id}`,
        idTag: `ep${episode.id}`,
        partLabel
    };
}

/** 根据当前页面 URL 解析对应的字幕查询目标。 */
async function resolveSubtitleTarget(urlString: string): Promise<SubtitleTarget> {
    const ref = parsePlayPageRef(urlString);
    if (!ref) {
        throw new Error('当前页面无法识别视频信息');
    }
    if (ref.kind === 'bangumi_ep' || ref.kind === 'bangumi_ss') {
        return resolveBangumiTarget(ref);
    }
    return resolveUgcTarget(ref);
}

/** 查询当前播放视频的可用字幕轨道，显式区分无字幕、需登录与 AI 生成中。 */
export async function querySubtitles(urlString: string): Promise<SubtitleQueryResult> {
    const [target, wbiKeys] = await Promise.all([
        resolveSubtitleTarget(urlString),
        getWbiKeys()
    ]);

    const params: Record<string, string | number> = {
        aid: target.aid,
        cid: target.cid
    };
    if (target.bvid) params.bvid = target.bvid;
    if (target.epId) params.ep_id = target.epId;

    const signedQuery = signWbiParams(params, wbiKeys.imgKey, wbiKeys.subKey);
    const result = await fetchJsonChecked<PlayerWbiV2Response>(
        `${BILIBILI_API.PLAYER_WBI_V2}?${signedQuery}`,
        'include',
        '获取字幕列表'
    );
    if (result.code !== 0 || !result.data) {
        if (result.code === -352 || result.code === -403) {
            invalidateWbiKeys();
        }
        throw new Error(result.message || `获取字幕列表失败（code: ${result.code}）`);
    }

    const rawSubtitles = Array.isArray(result.data.subtitle?.subtitles)
        ? result.data.subtitle.subtitles
        : [];
    const tracks: SubtitleTrack[] = [];
    for (const item of rawSubtitles) {
        if (typeof item.subtitle_url !== 'string' || !item.subtitle_url.trim()) continue;
        const lan = (item.lan || '').trim();
        const lanDoc = (item.lan_doc || lan || '未命名字幕').trim();
        tracks.push({
            id: String(item.id ?? `${lan}_${tracks.length}`),
            lan,
            lanDoc,
            subtitleUrl: normalizeSubtitleUrl(item.subtitle_url),
            isAi: item.type === 1 || lan.startsWith('ai-')
        });
    }

    if (tracks.length > 0) {
        return { target, tracks, status: 'ready' };
    }
    const needLogin = result.data.need_login_subtitle === true ||
        (rawSubtitles.length > 0 && result.data.login_mid === 0);
    if (needLogin) {
        return { target, tracks: [], status: 'login_required' };
    }
    if (rawSubtitles.some(item => item.ai_status === 1)) {
        return { target, tracks: [], status: 'ai_generating' };
    }
    return { target, tracks: [], status: 'empty' };
}

/** 拉取指定轨道的字幕 JSON 并校验每条时间轴与文本字段。 */
export async function fetchSubtitleCues(subtitleUrl: string): Promise<SubtitleCue[]> {
    const safeUrl = normalizeSubtitleUrl(subtitleUrl);
    const payload = await fetchJsonChecked<RawSubtitlePayload>(safeUrl, 'omit', '拉取字幕内容');
    if (!Array.isArray(payload.body)) {
        throw new Error('字幕文件格式无效：缺少 body 数组');
    }

    const cues: SubtitleCue[] = [];
    for (const item of payload.body) {
        if (typeof item.from !== 'number' || !Number.isFinite(item.from) ||
            typeof item.to !== 'number' || !Number.isFinite(item.to) ||
            typeof item.content !== 'string') {
            continue;
        }
        cues.push({ from: item.from, to: item.to, content: item.content });
    }
    if (cues.length === 0) {
        throw new Error('该字幕轨道内容为空');
    }
    return cues;
}

/** 将秒级浮点时间以整数毫秒换算为标准 SRT 时间戳（HH:MM:SS,mmm）。 */
export function formatSrtTimestamp(seconds: number): string {
    const totalMs = Math.max(0, Math.round(seconds * 1000));
    const ms = totalMs % 1000;
    const totalSec = Math.floor(totalMs / 1000);
    const sec = totalSec % 60;
    const totalMin = Math.floor(totalSec / 60);
    const min = totalMin % 60;
    const hour = Math.floor(totalMin / 60);

    const hh = String(hour).padStart(2, '0');
    const mm = String(min).padStart(2, '0');
    const ss = String(sec).padStart(2, '0');
    const mmm = String(ms).padStart(3, '0');
    return `${hh}:${mm}:${ss},${mmm}`;
}

/** 将字幕条目序列转换为标准 UTF-8 SRT 文本。 */
export function convertCuesToSrt(cues: SubtitleCue[]): string {
    const blocks: string[] = [];
    let index = 1;
    for (const cue of cues) {
        const text = cue.content.replace(/\r\n?/g, '\n').trim();
        if (!text) continue;
        const start = formatSrtTimestamp(cue.from);
        const end = formatSrtTimestamp(Math.max(cue.from, cue.to));
        blocks.push(`${index}\n${start} --> ${end}\n${text}`);
        index++;
    }
    if (blocks.length === 0) {
        throw new Error('该字幕轨道不包含有效文本');
    }
    return `${blocks.join('\n\n')}\n`;
}

/** 将字幕条目序列提取为逐行纯文本（不含时间戳）。 */
export function convertCuesToTxt(cues: SubtitleCue[]): string {
    const lines: string[] = [];
    for (const cue of cues) {
        const text = cue.content.replace(/\r\n?/g, '\n').trim();
        if (text) lines.push(text);
    }
    if (lines.length === 0) {
        throw new Error('该字幕轨道不包含有效文本');
    }
    return `${lines.join('\n')}\n`;
}

/** 清理文件名非法字符并限制片段长度，兼容 Windows 路径规范。 */
function sanitizeSegment(raw: string, maxLength: number): string {
    const cleaned = raw
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[. ]+$/g, '');
    return cleaned.slice(0, maxLength).replace(/[. ]+$/g, '') || 'subtitle';
}

/** 生成包含标题、视频标识、分 P/集信息与语言标签的安全文件名。 */
export function buildSubtitleFileName(
    target: SubtitleTarget,
    track: SubtitleTrack,
    format: SubtitleFormat
): string {
    const title = sanitizeSegment(target.title, MAX_TITLE_LENGTH);
    const idTag = sanitizeSegment(target.idTag, 32);
    const lan = sanitizeSegment(track.lanDoc, 32);
    const parts = [`${title} [${idTag}]`];
    if (target.partLabel) {
        parts.push(sanitizeSegment(target.partLabel, MAX_PART_LENGTH));
    }
    parts.push(lan);
    return `${parts.join('_')}.${format}`;
}
