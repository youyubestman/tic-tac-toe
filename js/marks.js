/*
 * 高清矢量 SVG 井字棋 X / O 棋子渲染模块（带柔和立体高光与主题高对比度）
 */
(function (global) {
  'use strict';

  function buildMarkSVG(player, opts) {
    const options = opts || {};
    const cls = options.className ? ` ${options.className}` : '';
    if (player === 'X') {
      return `
        <svg viewBox="0 0 100 100" class="ttt-mark-svg mark-x${cls}" aria-hidden="true">
          <g stroke-linecap="round" stroke-linejoin="round">
            <line x1="22" y1="22" x2="78" y2="78" stroke="url(#ttt-x-grad)" stroke-width="17"/>
            <line x1="78" y1="22" x2="22" y2="78" stroke="url(#ttt-x-grad)" stroke-width="17"/>
            <line x1="25" y1="22" x2="75" y2="72" stroke="rgba(255,255,255,0.34)" stroke-width="4.5"/>
            <line x1="75" y1="22" x2="25" y2="72" stroke="rgba(255,255,255,0.28)" stroke-width="4.5"/>
          </g>
        </svg>
      `;
    }
    return `
      <svg viewBox="0 0 100 100" class="ttt-mark-svg mark-o${cls}" aria-hidden="true">
        <circle cx="50" cy="50" r="30" fill="none" stroke="url(#ttt-o-grad)" stroke-width="16.5"/>
        <path d="M 31 32 A 28 28 0 0 1 68 30" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="4.5" stroke-linecap="round"/>
      </svg>
    `;
  }

  function buildBrandLogoSVG() {
    return `
      <svg viewBox="0 0 64 64" class="brand-logo-svg" aria-hidden="true">
        <line x1="23" y1="9" x2="23" y2="55" stroke="currentColor" stroke-opacity="0.28" stroke-width="3.2" stroke-linecap="round"/>
        <line x1="41" y1="9" x2="41" y2="55" stroke="currentColor" stroke-opacity="0.28" stroke-width="3.2" stroke-linecap="round"/>
        <line x1="9" y1="23" x2="55" y2="23" stroke="currentColor" stroke-opacity="0.28" stroke-width="3.2" stroke-linecap="round"/>
        <line x1="9" y1="41" x2="55" y2="41" stroke="currentColor" stroke-opacity="0.28" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M12 12 L20 20 M20 12 L12 20" stroke="#e44d3a" stroke-width="3.8" stroke-linecap="round"/>
        <path d="M28 28 L36 36 M36 28 L28 36" stroke="#e44d3a" stroke-width="3.8" stroke-linecap="round"/>
        <circle cx="48" cy="16" r="5" fill="none" stroke="#1e88c7" stroke-width="3.6"/>
        <circle cx="16" cy="48" r="5" fill="none" stroke="#1e88c7" stroke-width="3.6"/>
        <path d="M44 44 L52 52 M52 44 L44 52" stroke="#e44d3a" stroke-width="3.8" stroke-linecap="round"/>
      </svg>
    `;
  }

  const TTTMarks = {
    buildMarkSVG,
    buildBrandLogoSVG,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TTTMarks;
  }
  global.TTTMarks = TTTMarks;
})(typeof window !== 'undefined' ? window : globalThis);
