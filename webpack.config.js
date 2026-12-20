const path = require('path');
const CopyPlugin = require("copy-webpack-plugin"); // 引入插件

// 仅监听构建启用重载。完成写盘后发布标记，失败时保留上次输出。
const webpack = require('webpack');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');

module.exports = (_, argv) => {
  const watch = Boolean(argv.watch);
  let build;
  const development = watch ? [
    new webpack.DefinePlugin({
      DEV_BUILD_ID: webpack.DefinePlugin.runtimeValue(() => JSON.stringify(build), true),
    }),
    {
      apply(compiler) {
        compiler.hooks.watchRun.tap('DevReload', () => { build = randomUUID(); });
        compiler.hooks.done.tap('DevReload', stats => {
          if (stats.hasErrors()) return;
          fs.writeFileSync(path.join(compiler.outputPath, 'dev-build.json'), JSON.stringify({ build }));
        });
      },
    },
  ] : [];
  return {
    mode: 'production',
    // 1. 修改 entry：变成多入口对象
    entry: {
      content: './src/content.ts',
      background: watch ? ['./src/background.ts', './devReload.js'] : './src/background.ts',
      popup: './src/popup/popup.ts',
    },
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          use: 'ts-loader',
          exclude: /node_modules/,
        },
      ],
    },
    resolve: {
      extensions: ['.tsx', '.ts', '.js'],
    },
    output: {
      // 2. 修改 filename：使用 [name] 占位符，会自动生成 content.js 和 popup.js
      filename: '[name].js',
      path: path.resolve(__dirname, 'dist'),
      clean: watch ? { keep: 'dev-build.json' } : true,
    },
    // 3. 添加插件配置
    plugins: [
      ...development,
      new CopyPlugin({
        patterns: [
          { from: "src/styles/thumbnail.css", to: "thumbnail.css" },
          { from: "src/styles/favorite.css", to: "favorite.css" },
          { from: "src/styles/toolbar.css", to: "toolbar.css" },
          { from: "src/styles/inlineFilterBar.css", to: "inlineFilterBar.css" },
          { from: "src/popup/popup.html", to: "popup.html" },
          { from: "src/popup/popup.css", to: "popup.css" },
          {
            from: "manifest.json", to: "manifest.json",
            transform(content) {
              if (!watch) return content;
              const manifest = JSON.parse(content);
              manifest.host_permissions.push(...manifest.content_scripts[0].matches);
              return JSON.stringify(manifest, null, 2);
            },
          },
          { from: "icons", to: "icons", noErrorOnMissing: true },
        ],
      }),
    ],
  };
};
