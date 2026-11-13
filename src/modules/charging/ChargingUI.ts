import { FilterEngine } from '../../services/FilterEngine';
import { SELECTORS } from '../../constants/selectors';
import { findCoverInElement } from '../../utils/dom';
import { StyleManager } from '../../utils/style';

/**
 * 充电视频视觉层：复用 StyleManager 注入样式，过滤效果交给 FilterEngine。
 * 仅负责风控提示和充电角标，不维护独立的扫描生命周期。
 */

const BADGE_STYLE = `
.gemini-toast {
    position: fixed; top: 20px; right: 20px; padding: 12px 20px;
    background: #ff4d4f; color: white; border-radius: 8px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.15); z-index: 99999;
    font-size: 14px; display: flex; align-items: center; gap: 10px;
    animation: gemini-fade-in 0.3s ease;
}
@keyframes gemini-fade-in { from { opacity: 0; transform: translateY(-20px); } to { opacity: 1; transform: translateY(0); } }
.gemini-charging-badge {
    position: absolute; top: 0; right: 0;
    background: #fb7299; color: #fff; padding: 2px 6px;
    border-top-right-radius: inherit;
    border-bottom-left-radius: 4px;
    font-size: 11px; font-weight: bold;
    z-index: 10; pointer-events: none; line-height: 1.2;
    box-shadow: 0 1px 3px rgba(0,0,0,0.3);
}
`;

export class ChargingUI {
  /** 注入充电角标及风控提示样式。 */
  public injectStyle() {
    StyleManager.inject('gemini-charging-style', BADGE_STYLE);
  }

  /** 展示风控暂停提示。 */
  public showToast(message: string) {
    const toast = document.createElement('div');
    toast.className = 'gemini-toast';
    toast.innerHTML = `<span>⚠️</span> <span>${message}</span>`;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.style.transition = 'opacity 0.5s ease, transform 0.5s ease';
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(-20px)';
        setTimeout(() => toast.remove(), 500);
    }, 5000);
  }

  /**
   * 报告充电筛选是否命中，视觉效果由共享引擎决定。
   */
  public applyFilter(card: HTMLElement, matched: boolean): void {
    FilterEngine.getInstance().setMatch(card, 'charging', matched);
  }

  /**
   * 在封面添加充电专属角标。
   */
  public applyBadge(card: HTMLElement): void {
    const cover = findCoverInElement(card) || card;
    
    if (getComputedStyle(cover).position === 'static') {
      cover.style.position = 'relative';
    }

    let badge = cover.querySelector('.gemini-charging-badge');
    if (!badge) {
      badge = document.createElement('div');
      badge.className = 'gemini-charging-badge';
      badge.textContent = '充电专属';
      cover.appendChild(badge);
    }
  }

  /** 清除已确认非充电视频的过滤效果。 */
  public markSafe(card: HTMLElement): void {
    FilterEngine.getInstance().setMatch(card, 'charging', false);
  }

  /** 开关切换时清除共享扫描范围内的旧命中和角标，再由扫描器重新应用。 */
  public clearVisuals(): void {
    document.querySelectorAll<HTMLElement>(SELECTORS.VIDEO_CARD.ENTITY.join(', ')).forEach(el => {
        FilterEngine.getInstance().setMatch(el, 'charging', false);
        const badge = el.querySelector('.gemini-charging-badge');
        if (badge) badge.remove();
    });
  }
}
