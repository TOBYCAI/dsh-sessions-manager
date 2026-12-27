/**
 * dsh-sessions-manager — browser half: renders a single "会话管理" settings
 * section (settings.section list slot) that unifies archived-session
 * management and cross-workspace moving. It talks to the host half's
 * /archived-sessions/* JSON routes by fetch, showing every conversation with
 * its archive state and offering archive / restore / delete / move (and batch)
 * actions. All DOM/runtime wiring failures are logged, never thrown — a thrown
 * plugin apply takes down the whole web-shell boot.
 *
 * @module dsh-sessions-manager/client
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { aliveSessionCount, applyTagFilter, canDropOnWorkspace, cascadeNoun, collapsedVisibleTotal, countRenderedVisible, deriveKidsByParent, deriveKidsKindByParent, dragAutoScrollStep, effectiveTitleOf, filterShapeFromSaved, filterSnapshotOf, foldBranches, foldOrphanSubagents, foldSubagents, isBoundChildInfo, kidsBadgeA11y, kidsKindOf, matchWorkspaceFilter, MENU_ICON_KEYS, noticeToastPlan, openSubagentToast, overflowPlan, overlayStarred, PANEL_RENDER_STEP, pathTail, rangeSelectIds, STAR_PATH, remainingRows, sessionForNodes, shortId, shouldHideEmptyGroup, sidebarWatchNeedsRebind, STAR_ICON_KEYS, starMenuIconKey, starMenuLabel, starredOf, subRowLabel, subRowStaggerMs, subTreeHasColdTitle, subTreeWarming, tagDeleteConfirm, titleBackfillDecision, toastDurationFor, unreadMenuIconKey, visibleSlice, workspaceForNodes, WS_GONE, WS_UNGROUPED } from './logic.js'

export const inject = ['slots']

const PANEL_PREFS_KEY = 'dsm-panel-prefs-v1'
function loadPanelPrefs() {
  try { return JSON.parse(localStorage.getItem(PANEL_PREFS_KEY) || '{}') || {} } catch (e) { return {} }
}

const CSS = `
/* 设计令牌直连 runtime：0.2.0 起 fill-elevated / fill-subtle / fill-secondary /
   label-inverted / state-warning-primary 这五个 alias 已不存在（0.2.2-rc.5 令牌表
   复核仍然没有），一律改用 bg-layer-1 / bg-layer-2 / label-primary-foreground /
   state-warn-primary。3.7.12 及更早版本靠一段 :where(:root) 重映射兜底，3.7.13
   直接在引用处写新名——少一层间接，也不再把旧名重新注入全局命名空间。 */
/* 原生 <select> 的弹出列表由 Chromium 按 color-scheme 绘制，不声明时暗色主题下
   仍是白底，叠加未适配的文字色导致不可读；跟随 DSH 的暗色主题标记切换。 */
.archv{color-scheme:light}
body[data-ds-dark-theme] .archv{color-scheme:dark}
/* 兜底：原生弹层行的配色直接写在 option 上（Chromium 按 option 自身的
   background/color 绘制弹层），即使 color-scheme 判定被扩展或环境干扰，
   暗色下也不会出现白底配浅色文字的不可读组合。 */
.archv option{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.archv{--dsm-radius-tag:9px;--dsm-radius-ctl:9px;--dsm-radius-sheet:10px;--dsm-radius-card:12px;display:flex;flex-direction:column;gap:4px;max-width:800px;padding:8px 2px 28px}
.archv-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 10px}
.archv-title{font-size:16px;font-weight:650;color:var(--dsw-alias-label-primary);letter-spacing:-0.01em;margin:0}
.archv-stamp{font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsm-radius-tag);padding:2px 8px;white-space:nowrap;cursor:pointer;transition:color .15s ease,border-color .15s ease}
.archv-stamp:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l3)}
.archv-count{font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-tag);padding:1px 8px;flex:none}
.archv-seg{position:relative;display:inline-flex;align-items:center;margin-left:auto;padding:3px;border-radius:11px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);max-width:100%;overflow-x:auto;scrollbar-width:none}
.archv-seg::-webkit-scrollbar{display:none}
.archv-seg-thumb{position:absolute;top:3px;bottom:3px;left:0;border-radius:8px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);box-shadow:0 1px 3px rgb(0 0 0/.12),0 1px 1px rgb(0 0 0/.06);pointer-events:none;opacity:0;transition:transform .24s cubic-bezier(.32,.72,0,1),width .24s cubic-bezier(.32,.72,0,1),opacity .16s ease}
.archv-seg-btn{position:relative;z-index:1;appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:26px;padding:0 11px;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;font-weight:500;white-space:nowrap;cursor:pointer;transition:color .16s ease}
.archv-seg-btn:hover:not(:disabled){color:var(--dsw-alias-label-primary)}
.archv-seg-btn-on,.archv-seg-btn-on:hover:not(:disabled){color:var(--dsw-alias-label-primary);font-weight:600}
.archv-seg-btn:disabled{opacity:.45;cursor:default}
.archv-seg-dot{width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-state-business-primary);flex:none}
.archv-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.archv-err{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent);border-radius:var(--dsm-radius-sheet);color:var(--dsw-alias-state-error-primary);font-size:12px;margin-bottom:10px}
.archv-errretry{appearance:none;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);background:transparent;color:inherit;border-radius:8px;padding:4px 10px;font-size:11px;cursor:pointer;flex:none}
.sess-fwrap{margin:0 0 12px}
.sess-filter{display:flex;align-items:center;gap:6px}
/* 低频分类（已收藏/空白/回收站）横向收纳：默认 max-width:0 隐藏，点按箭头
   （sess-fmore-open）或低频分类处于选中态（sess-fsec-on）时向右展开；
   max-width 过渡做横向滑出动画，overflow 裁剪回缩过程。 */
.sess-fmore{display:inline-flex;align-items:center;gap:6px;max-width:0;opacity:0;overflow:hidden;white-space:nowrap;transform:translateX(-8px);visibility:hidden;transition:max-width .22s ease,opacity .18s ease,transform .22s ease,visibility 0s .22s}
.sess-fwrap.sess-fmore-open .sess-fmore,.sess-fwrap.sess-fsec-on .sess-fmore{max-width:30em;opacity:1;transform:none;visibility:visible;transition:max-width .22s ease,opacity .18s ease,transform .22s ease}
.sess-farrow{appearance:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border:none;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;flex:none;padding:0;opacity:.45;pointer-events:auto;transition:opacity .18s ease,color .18s ease}
/* 箭头默认紧跟三个主 tab 右边（悬停筛选行才浮现）；展开组撑开后把它推到
   行尾。无外圈底色，只渲染 svg 本体。隐藏态用 pointer-events:none 挡住
   误点；展开态（含选中低频分类的兜底）常驻——收起入口不能消失。 */
.sess-fwrap:hover .sess-farrow,.sess-fwrap.sess-fmore-open .sess-farrow,.sess-fwrap.sess-fsec-on .sess-farrow{opacity:1;pointer-events:auto}
.sess-farrow:hover{color:var(--dsw-alias-label-primary)}
.sess-farrow svg{display:block;transition:transform .22s ease}
.sess-fwrap.sess-fmore-open .sess-farrow svg,.sess-fwrap.sess-fsec-on .sess-farrow svg{transform:rotate(180deg)}
.sess-fbtn{appearance:none;min-height:30px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);border-radius:var(--dsm-radius-tag);font-size:12px;font-weight:500;cursor:pointer}
.sess-fbtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.sess-fbtn-on{background:var(--dsw-alias-interactive-bg-active);color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l3)}
.sess-tools{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:0 0 8px}
.sess-tools-4{grid-template-columns:repeat(auto-fit,minmax(132px,1fr))}
/* T4 起搜索行有 5 个字段（搜索/工作区/标签/排序/分组）：搜索框独占首行铺满，
   4 个下拉筛选均分第二行（4 列各得充裕宽度，避免「分组」等短下拉被挤截断）；
   <=760px 折成 2×2，<=640px 收成单列。 */
.sess-tools-5{grid-template-columns:repeat(4,minmax(0,1fr))}
.sess-tools-5>:first-child{grid-column:1/-1}
.dsm-kids{display:flex;flex-direction:column;gap:6px;margin:10px 0 2px;margin-left:43px;padding-left:10px;border-left:2px solid var(--dsw-alias-border-l3);animation:archv-sheet-in .14s ease-out}
.dsm-kid .dsm-kids{margin-left:8px;margin-top:6px}
.dsm-kids-toggle{appearance:none;min-height:22px;padding:0 9px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 40%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);color:var(--dsw-alias-state-business-primary);border-radius:var(--dsm-radius-tag);font:inherit;font-size:11px;font-weight:500;cursor:pointer;flex:none;white-space:nowrap;transition:background-color .14s ease,transform .1s ease}
.dsm-kids-toggle:hover{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent)}
.dsm-kids-toggle:active{transform:scale(.96)}
.dsm-src-head{display:flex;align-items:center;gap:8px;padding:5px 9px;border:1px dashed var(--dsw-alias-border-l3);border-radius:var(--dsm-radius-ctl);font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsm-src-head .dsm-src-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-kid{display:flex;flex-direction:column;gap:6px;min-width:0}
.dsm-kid-row{display:flex;align-items:center;gap:8px;min-width:0}
.dsm-kid-name{flex:1 1 auto;min-width:0;font-size:12px;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-kid-meta{font-size:11px;color:var(--dsw-alias-label-tertiary);flex:none;white-space:nowrap}
.dsm-kid-acts{display:flex;align-items:center;gap:6px;flex:none;margin-left:auto}
.dsm-kid-acts .archv-btn{min-height:26px;padding:0 9px;font-size:11px}
.sess-field{display:flex;flex-direction:column;gap:0;min-width:0;position:relative}
.sess-field label{font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.sess-field input,.sess-field select{box-sizing:border-box;width:100%;min-height:34px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-ctl);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px}
.sess-results{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-tertiary);margin:0 0 6px}
/* T4 后计数行右侧挂了「保存筛选」控件组，正文独占左侧可收缩。 */
.sess-results-main{flex:1 1 auto;min-width:0}
.archv button:focus-visible,.archv input:focus-visible,.archv select:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.sess-batch{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 2px;margin-bottom:4px;border-bottom:1px solid transparent;transition:background-color .15s ease,border-color .15s ease;animation:archv-sheet-in .14s ease-out}
/* issue #7：勾选后批量操作栏吸顶——列表再长，操作按钮也一直在手边；保持同边距与细底线，避免整块浮起和跳动。 */
.sess-batch-pin{position:sticky;top:0;z-index:30;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 88%,transparent);backdrop-filter:blur(10px);border-bottom-color:var(--dsw-alias-border-l1)}
.sess-btntext{font-size:12px;color:var(--dsw-alias-label-tertiary);flex:none}
.sess-batch-pin .sess-btntext{color:var(--dsw-alias-label-primary);font-weight:500}
.archv-list{display:flex;flex-direction:column;gap:9px}
.archv-card{display:flex;flex-direction:column;align-items:stretch;gap:0;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-card);background:var(--dsw-alias-bg-layer-2);transition:border-color .15s ease,background-color .15s ease}
.archv-card:hover{border-color:var(--dsw-alias-border-l4)}
.archv-card-sel{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 4%,var(--dsw-alias-bg-layer-2))}
.archv-card-sel:hover{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 75%,transparent)}
.archv-card-exp{border-color:var(--dsw-alias-border-l4);background:var(--dsw-alias-bg-layer-1)}
.archv-row{display:flex;align-items:center;gap:14px;width:100%;min-width:0}
.archv-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.archv-titlerow{display:flex;align-items:center;gap:8px;min-width:0}
.archv-name{font-size:13px;font-weight:550;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:0 1 auto}
.archv-meta{display:flex;align-items:center;gap:7px;flex-wrap:nowrap;min-width:0;overflow:hidden}
.archv-wtag{display:inline-flex;align-items:center;gap:4px;min-width:0;flex:0 1 auto;font-size:11px;font-weight:500;line-height:1;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-tag);padding:3px 8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.archv-wgone{border-style:dashed;color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent)}
.archv-active{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 8%,transparent)}
.archv-date{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;flex:none}
.dsm-branch-chip{display:inline-flex;align-items:center;flex:none;min-height:22px;padding:0 9px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,transparent);border-radius:var(--dsm-radius-tag);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,transparent);color:var(--dsw-alias-state-success-primary);font-size:11px;font-weight:500;line-height:1;white-space:nowrap}
.dsm-empty-chip{display:inline-flex;align-items:center;flex:none;min-height:22px;padding:0 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-tag);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-tertiary);font-size:11px;font-weight:500;line-height:1;white-space:nowrap}
/* 3.7.0 T4 标签 chip 系：卡片标题行内、分支/空白 chip 之后。警示色系区别于
   分支（绿）/空白（灰），名字超长省略号；+N 计数 chip 中性色。 */
.dsm-tagchip{display:inline-flex;align-items:center;flex:none;max-width:9em;min-height:22px;padding:0 8px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#EAB308) 45%,transparent);border-radius:var(--dsm-radius-tag);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#EAB308) 10%,transparent);color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:500;line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsm-tagchip-more{max-width:none;color:var(--dsw-alias-label-tertiary);border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.archv-id{appearance:none;border:none;background:none;padding:0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;color:var(--dsw-alias-label-tertiary);flex:none;margin-left:auto;white-space:nowrap;cursor:pointer;opacity:.6;transition:color .12s ease,opacity .14s ease}
.archv-id:hover{color:var(--dsw-alias-label-secondary)}
.archv-id-copied{color:var(--dsw-alias-state-business-primary);opacity:1}
.archv-dot{color:var(--dsw-alias-border-l3);flex:none}
.archv-check{width:15px;height:15px;accent-color:var(--dsw-alias-state-business-primary);flex:none;cursor:pointer;opacity:.38;transition:opacity .14s ease}
.archv-star{appearance:none;width:22px;height:22px;flex:none;display:inline-flex;align-items:center;justify-content:center;border:none;background:0 0;padding:0;line-height:0;color:var(--dsw-alias-label-tertiary);cursor:pointer;border-radius:50%;opacity:.35;transition:color .15s ease,transform .12s ease,opacity .14s ease}
.archv-star:hover{background:0 0;color:var(--dsw-alias-label-secondary);transform:scale(1.12)}
.archv-star:active{transform:scale(.92)}
.archv-card:hover .archv-check,.archv-card:focus-within .archv-check,.archv-check:checked,.archv-card:hover .archv-star,.archv-card:focus-within .archv-star,.archv-card:hover .archv-id,.archv-card:focus-within .archv-id,.archv-card:hover .more-btn,.archv-card:focus-within .more-btn,.more-btn[aria-expanded="true"]{opacity:1}
.archv-star svg{fill:none;stroke:currentColor;stroke-width:1.5;stroke-linejoin:round;stroke-linecap:round;display:block}
.archv-star-on,.archv-star-on:hover{color:var(--dsw-alias-state-business-primary);opacity:1}
.archv-star-on svg{fill:currentColor}
.archv-body{flex:1;min-width:0;display:flex;align-items:center;gap:12px}
.archv-actions{display:flex;gap:8px;flex:none;flex-wrap:nowrap;justify-content:flex-end}
.archv-btn{appearance:none;min-height:32px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);border-radius:var(--dsm-radius-ctl);font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:6px;text-align:center;transition:background-color .15s ease,border-color .15s ease,color .15s ease,transform .1s ease}
.archv-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.archv-btn:active:not(:disabled){transform:scale(.98)}
.archv-btn-on,.archv-btn-on:hover:not(:disabled){border-color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-state-business-primary)}
.archv-btn:disabled{opacity:.5;cursor:default}
.archv-del{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent)}
.archv-del:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);color:var(--dsw-alias-state-error-primary)}
.archv-go{color:var(--dsw-alias-state-business-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent)}
.archv-go:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);color:var(--dsw-alias-state-business-primary)}
.archv-empty{display:flex;align-items:center;gap:10px;padding:20px 14px;border:1px dashed var(--dsw-alias-border-l3);border-radius:var(--dsm-radius-card);color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.5}
.archv-skel{display:flex;flex-direction:column;gap:8px}
.archv-skel-card{height:58px;border-radius:var(--dsm-radius-card);background:var(--dsw-alias-bg-layer-1);position:relative;overflow:hidden}
.archv-skel-card::after{content:'';position:absolute;inset:0;transform:translateX(-100%);background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--dsw-alias-bg-layer-2) 75%,transparent),transparent);animation:archv-shimmer 1.4s infinite}
.archv-status{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:2147483601;background:linear-gradient(var(--dsw-alias-bg-layer-2),var(--dsw-alias-bg-layer-2)),var(--dsw-alias-bg-layer-1,Canvas);border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);padding:9px 16px;border-radius:999px;font-size:12px;line-height:1.5;text-align:center;box-shadow:0 8px 24px rgb(0 0 0/.25);display:flex;align-items:center;gap:8px;animation:archv-pop .18s ease-out;max-width:min(92vw,480px);cursor:pointer}
.archv-status-long{border-radius:14px;text-align:left}
.archv-spin{width:12px;height:12px;border:2px solid color-mix(in srgb,var(--dsw-alias-label-secondary) 35%,transparent);border-top-color:var(--dsw-alias-label-secondary);border-radius:50%;animation:archv-rot .8s linear infinite;flex:none}
@keyframes archv-shimmer{100%{transform:translateX(100%)}}
@keyframes archv-rot{to{transform:rotate(360deg)}}
@keyframes archv-pop{from{opacity:0;transform:translateX(-50%) translateY(10px)}}
@keyframes archv-menu-in{from{opacity:0;transform:translateY(-4px) scale(.97)}}
@keyframes archv-sheet-in{from{opacity:0;transform:translateY(-6px)}}
@keyframes archv-dlg-in{from{opacity:0;transform:scale(.96)}}
@keyframes archv-fade-in{from{opacity:0}}
/* 失败提示用警示色 + 加粗，并停留更久（需要用户读完去做下一步操作）。 */
.archv-status-err{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary);font-weight:500}
.archv button:focus-visible,.archv input:focus-visible,.archv select:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
.archv-more-row{display:flex;justify-content:center;padding:8px 0 4px}
.archv-link-btn{appearance:none;border:none;background:transparent;color:var(--dsw-alias-state-business-primary);font:inherit;font-size:12px;font-weight:500;padding:0 4px;margin-left:8px;cursor:pointer;text-decoration:none}
.archv-link-btn:hover{text-decoration:underline}
@media (hover:none){.archv-check,.archv-star,.archv-id,.more-btn{opacity:1}}
@media (max-width:760px){.sess-tools-5{grid-template-columns:repeat(2,minmax(0,1fr))}.sess-tools-5>:first-child{grid-column:1/-1}}
@media (max-width:640px){.archv-seg{margin-left:0;width:100%}.archv-seg-btn{flex:1;min-height:32px;padding:0 8px}.archv-check,.archv-star,.archv-id,.more-btn{opacity:1}.archv-card{flex-direction:column;align-items:stretch;gap:10px}.archv-actions{justify-content:flex-end}.sess-tools,.sess-tools-4,.sess-tools-5{grid-template-columns:1fr}.sess-fbtn,.archv-btn{min-height:40px}.archv-star{width:30px;height:30px}.archv-star svg{width:22px;height:22px}.dsm-kids{margin-left:10px}.archv-titlerow{flex-wrap:wrap}.dsm-kid-row{flex-wrap:wrap}.dsm-kid-acts{margin-left:0}}
.mv-sheet{width:100%;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;margin-top:12px;padding:14px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-sheet);background:var(--dsw-alias-bg-layer-1);animation:archv-sheet-in .15s ease-out}
.mv-sheet-head{display:flex;align-items:center;justify-content:space-between;gap:10px}
.mv-sheet-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);margin:0}
.mv-sheet-close{appearance:none;width:26px;height:26px;color:var(--dsw-alias-label-secondary);background:0 0;border:none;border-radius:7px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font-size:16px;line-height:1}
.mv-sheet-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.mv-seg{display:flex;gap:2px;padding:2px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-sheet);width:100%}
.mv-segbtn{appearance:none;flex:1;min-height:30px;padding:0 12px;border:none;background:transparent;color:var(--dsw-alias-label-secondary);border-radius:8px;font-size:12px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.mv-segbtn:hover:not(:disabled){color:var(--dsw-alias-label-primary)}
.mv-segbtn-on{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:0 1px 2px rgb(0 0 0/.08)}
.mv-field{display:flex;flex-direction:column;gap:6px}
.mv-field label.mv-field-label{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.mv-field select,.mv-field input[type=text]{box-sizing:border-box;appearance:none;width:100%;min-height:34px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-ctl);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-size:12px;font-family:inherit}
.mv-field select:focus-visible,.mv-field input[type=text]:focus-visible,.mv-sheet-close:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
.mv-browse-row{display:flex;align-items:center;gap:8px}
.mv-browse-row input[type=text]{flex:1;min-width:0}
.mv-foot{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:2px}
@media (max-width:640px){.archv-row{flex-wrap:wrap}.mv-sheet{padding:12px}}
.dtl-sheet{margin-top:12px;padding:14px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-sheet);background:var(--dsw-alias-bg-layer-1);animation:archv-sheet-in .15s ease-out}
.dtl-sheet-head{display:flex;align-items:center;justify-content:space-between;gap:10px}
.dtl-sheet-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);margin:0}
.dtl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;margin-top:10px}
.dtl-cell{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);min-width:0}
.dtl-k{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dtl-v{font-size:12px;color:var(--dsw-alias-label-primary);word-break:break-all}
.dtl-sec{margin-top:12px}
.dtl-export{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dtl-export .archv-btn{text-decoration:none}
.dtl-note{margin-top:8px;font-size:11px;color:var(--dsw-alias-label-tertiary);line-height:1.5}
.dtl-sec-t{font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary);text-transform:uppercase;letter-spacing:.03em;margin-bottom:6px}
.dtl-tags{display:flex;flex-wrap:wrap;gap:6px}
.dtl-tag{display:inline-flex;font-size:11px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-tag);padding:2px 8px}
.dtl-list{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:3px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.dtl-list code,.dtl-paths code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;color:var(--dsw-alias-label-primary);word-break:break-all}
.dtl-filetool{color:var(--dsw-alias-label-tertiary)}
.dtl-paths{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--dsw-alias-label-secondary);word-break:break-all}
.more-wrap{position:relative;flex:none}
.more-btn{appearance:none;width:28px;height:28px;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;line-height:1;opacity:.55;transition:background-color .14s ease,color .14s ease,transform .1s ease,opacity .14s ease}
.more-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.more-btn:active{transform:scale(.94)}
.more-menu{position:absolute;top:calc(100% + 4px);right:0;z-index:60;min-width:160px;padding:5px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsm-radius-sheet);box-shadow:0 10px 32px rgb(0 0 0/.24);display:flex;flex-direction:column;gap:1px;transform-origin:top right;animation:archv-menu-in .12s cubic-bezier(.16,1,.3,1)}
.more-item{appearance:none;display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;border:none;background:transparent;color:var(--dsw-alias-label-primary);border-radius:7px;font-size:12.5px;cursor:pointer;white-space:nowrap;text-align:left;transition:background-color .12s ease,color .12s ease}
.more-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.more-item:disabled{opacity:.42;cursor:default}
.more-item-danger{color:var(--dsw-alias-state-error-primary)}
.more-item-danger:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);color:var(--dsw-alias-state-error-primary)}
.dlg-backdrop{position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.45);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;animation:archv-fade-in .15s ease-out}
.dlg{width:min(420px,92vw);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l3);border-radius:14px;padding:18px;box-shadow:0 16px 48px rgb(0 0 0/.28);display:flex;flex-direction:column;gap:12px;animation:archv-dlg-in .16s cubic-bezier(.16,1,.3,1)}
.dlg-title{font-size:15px;font-weight:650;color:var(--dsw-alias-label-primary);margin:0}
.dlg-text{font-size:13px;line-height:1.6;color:var(--dsw-alias-label-secondary);margin:0;word-break:break-all}
/* issue #18 第 4 条：删除确认框里的「连带子代理」勾选行。与面板其它勾选项
   同一套视觉语言（13px / 中性标签色 / 8px 间距），不自造按钮样式。 */
.dlg-check{display:flex;align-items:flex-start;gap:8px;font-size:13px;line-height:1.55;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dlg-check input{margin:2px 0 0;flex:none}
.dlg-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}
/* ---- T4 标签编辑/管理 sheet 与筛选保存控件（全部走 --dsw token） ---- */
.dsm-taglist{display:flex;flex-direction:column;gap:2px;max-height:240px;overflow:auto}
.dsm-tagcheck{display:flex;align-items:center;gap:8px;min-width:0;padding:5px 2px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer;border-radius:7px}
.dsm-tagcheck:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsm-tagcheck input{width:15px;height:15px;accent-color:var(--dsw-alias-state-business-primary);cursor:pointer;flex:none}
.dsm-tagcheck-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-tagrow{display:flex;align-items:center;gap:8px;min-width:0;padding:6px 0;border-bottom:1px solid var(--dsw-alias-border-l2)}
.dsm-tagrow:last-child{border-bottom:none}
.dsm-tag-name{flex:0 1 auto;min-width:0;font-size:12.5px;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-tag-input{box-sizing:border-box;flex:1 1 auto;min-width:0;min-height:28px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-ctl);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-size:12px;font-family:inherit}
.dsm-tag-input:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
.dsm-tag-acts{display:flex;align-items:center;gap:6px;flex:none;margin-left:auto}
.dsm-tag-acts .archv-btn{min-height:26px;padding:0 9px;font-size:11px}
.dsm-tag-acts select{appearance:none;min-height:26px;padding:0 6px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-ctl);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;font-family:inherit;max-width:10em}
.dsm-fbar{display:flex;align-items:center;gap:6px;flex:none;margin-left:auto;flex-wrap:wrap}
.dsm-fbar .archv-btn{min-height:24px;padding:0 8px;font-size:11px}
.dsm-fbar select{appearance:none;min-height:24px;padding:0 6px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-ctl);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;font-family:inherit;max-width:12em}
.dsm-fbar input{box-sizing:border-box;min-width:9em;min-height:24px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsm-radius-ctl);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-size:11px;font-family:inherit}
@media (max-width:640px){.dsm-fbar{margin-left:0;width:100%;justify-content:flex-end}.dsm-tag-acts{margin-left:auto;flex-wrap:wrap;justify-content:flex-end}}
/* 降级块必须放在模板最后：同特异性下后写的 animation/transition 会覆盖先写的
   animation:none（v3.9.5 里 .mv-sheet/.dtl-sheet/.more-menu/.dlg-backdrop/.dlg
   的动画声明在旧位置之后，reduced-motion 对它们不生效）。新增动画后不要往前挪。 */
@media (prefers-reduced-motion:reduce){.archv-skel-card::after{animation:none}.archv-card,.archv-btn,.archv-star,.archv-check,.archv-id,.dsm-kids-toggle,.more-btn,.more-item,.archv-seg-thumb,.archv-seg-btn{transition:none}.archv-star:hover,.archv-star:active,.archv-btn:active:not(:disabled),.dsm-kids-toggle:active,.more-btn:active{transform:none}.archv-status,.archv-spin,.more-menu,.mv-sheet,.dtl-sheet,.dsm-kids,.dlg-backdrop,.dlg,.sess-batch{animation:none}}
`

function fmtDate(iso) {
  if (!iso) return null
  const d = new Date(iso)
  if (isNaN(d.getTime())) return null
  try {
    return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d)
  } catch {
    return String(iso)
  }
}

function fmtBytes(n) {
  if (!n && n !== 0) return null
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n
  let u = -1
  do { v /= 1024; u++ } while (v >= 1024 && u < units.length - 1)
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[u]}`
}

function pathName(p) {
  if (!p) return null
  const parts = String(p).replace(/\\+$/, '').split(/[/\\]/)
  return parts[parts.length - 1] || p
}

// 服务端 409 错误码：会话正被 DSH 占用写权限（0.1.3 单写者机制）。切走会话后
// 原地重试即可，所以这类失败要给用户一个「重试」入口。
const BUSY_CODE = 'DSM_SESSION_BUSY'

async function postJSON(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body || {}),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) {
    // 保留服务端错误码：UI 需要据此区分「可重试」的失败（如 DSM_SESSION_BUSY
    // —— 会话正被 DSH 占用写权限，切走会话后原地重试即可）与重试也无用的错误。
    const error = new Error((data && (data.error || data.message)) || `request failed (${res.status})`)
    if (data && data.code) error.code = data.code
    throw error
  }
  return data
}

// 打开一个会话（尤其是侧栏不渲染的子代理会话）。
//
// 支持底板 DSH 0.2：sessions 是会话数据流服务（retain/release/readPage…），
// 切换会话的唯一公开入口是 uiWorkspace.openSession(target)。target 为会话 id
// 字符串，或 {parentSessionId, childSessionId, mode} 子代理地址；id 命中已加载
// 目录的子代理时核心会自动解析地址。核心侧栏点会话走的就是这条路径。
// ≤0.1.6 那套 ctx.get('sessions').open / openSubagent 已随 0.1.x 下线。
// 拿不到服务时返回 null，由调用方给出降级提示，绝不触碰私有内部状态。
let dsmClientCtx = null
function dsmSessionsService() {
  try {
    if (!dsmClientCtx || typeof dsmClientCtx.get !== 'function') return null
    const ui = dsmClientCtx.get('uiWorkspace')
    if (!ui || typeof ui.openSession !== 'function') return null
    let lastOpened = null
    const bridge = {
      open(id) {
        if (id === null || id === undefined) return
        const target = String(id)
        // 地址未加载的子代理会在这里被核心拒绝（unknown session），调用方
        // 依赖抛错落回子代理地址路径，因此不吞异常。
        ui.openSession(target)
        lastOpened = target
      },
      openSubagent(address) {
        if (address === null || address === undefined) return
        if (typeof address === 'object') {
          // 逐字段原样透传（parentSessionId / childSessionId / mode），核心的
          // retain 直接以该地址解析历史路由。
          ui.openSession(address)
          lastOpened = String(address.childSessionId)
        } else {
          bridge.open(address)
        }
      },
      // 子代理目录由投影自动维护，无需手动刷新。
      refreshSubagents() {},
    }
    // dsmCurrentSessionId 走 list.getSnapshot().current 校验切换结果；核心未公开
    // 等价快照，以自己最近一次成功提交的目标为准。
    Object.defineProperty(bridge, 'list', {
      configurable: true,
      get() { return { getSnapshot: () => ({ current: lastOpened }) } },
    })
    return bridge
  } catch (e) { return null }
}
function dsmCurrentSessionId(svc) {
  try {
    const snap = svc && svc.list && typeof svc.list.getSnapshot === 'function' ? svc.list.getSnapshot() : null
    return snap && snap.current != null ? String(snap.current) : null
  } catch (e) { return null }
}
// 返回 Promise<'ok' | 'no-service' | 'failed'>：只回 true/false 的话，调用方
// 只能给出一句「打不开」的笼统提示——用户既不知道为什么，也不知道下一步该
// 怎么办。区分原因后提示才能说清「去哪儿、做什么」。
async function dsmOpenSessionById(childId, directParentId, childOrigin) {
  const sid = String(childId || '')
  if (!sid) return 'failed'
  const svc = dsmSessionsService()
  if (!svc) return 'no-service'
  const parent = directParentId ? String(directParentId) : null
  // 1) 直接选中（对仍在会话列表里的子代理最省事）。旁支（0.3+）加入来源会话
  //    的工作区，是正经列表成员，这条路径对它同样成立。
  if (typeof svc.open === 'function') {
    try {
      svc.open(sid)
      await new Promise((r) => setTimeout(r, 350))
      if (dsmCurrentSessionId(svc) === sid) return 'ok'
    } catch (e) { /* 落到目录地址路径 */ }
  }
  // 2) 官方子代理目录路径：父会话头部的目录是 DSH 为子代理准备的导航入口，
  //    这里复用同一个地址契约（parentSessionId 必须是「直接父」，孙代也一样）。
  //    旁支不走这条：SubagentAddress 是子代理专属契约，旁支的持久地址就是
  //    会话 id 本身，第 1 步失败时如实报失败，不拿错误契约碰运气。
  if (parent && childOrigin !== 'side' && typeof svc.openSubagent === 'function') {
    try {
      if (typeof svc.refreshSubagents === 'function') await svc.refreshSubagents(parent)
      svc.openSubagent({ parentSessionId: parent, childSessionId: sid, mode: 'continuable' })
      await new Promise((r) => setTimeout(r, 350))
      if (dsmCurrentSessionId(svc) === sid) return 'ok'
      // openSubagent 是同步 void，无法从返回值判断成败：地址已提交、当前会话
      // 可能因父会话上下文尚未就绪而稍后才切换，这里按成功处理避免重复触发。
      return 'ok'
    } catch (e) { /* 落到失败提示 */ }
  }
  return 'failed'
}

// ---- 活跃会话上报：host 判定「用户正在看哪个会话」的唯一来源 ----------------
//
// 0.1.7+ / 0.2.x 的 host 进程里没有 activeSession / currentSession /
// sessions.active 任何一个访问器（实测三个探测全部落空），它根本无从判断用户在
// 看哪个会话——但必须判断，否则两条保护形同虚设：
//   * 移动：活跃会话被写锁持有，硬动盘要排队（409 / queued）
//   * 自动归档：正在看的会话不该被默默归档掉
// 能看到 UI 状态的是客户端，所以由它周期性上报；host 只在心跳新鲜期内采信
// （见 src/active-session.js 的 TTL 说明：过期即失效，宁可漏判也不误判）。
//
// 探测顺序：uiWorkspace 的 selection 快照（持久化在 dsh.sessions.current，即
// 启动时恢复的那个选中项，最权威）→ uiWorkspace 的 mainView 引用（mainReference）
// → 旧核心 sessions.list.getSnapshot().current。
// 前两者是客户端服务对象上的字段，全部 try/catch 包裹：上游改名/重构只会退化成
// 「探测不到」（放行移动，移动路径本身有写锁 + 备份回滚兜底），不会抛错。
const DSM_CLIENT_ID = (() => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch (e) { /* 非安全上下文没有 randomUUID */ }
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
})()

export function dsmActiveSessionId() {
  try {
    if (!dsmClientCtx || typeof dsmClientCtx.get !== 'function') return null
    const ui = dsmClientCtx.get('uiWorkspace')
    if (ui) {
      const snap = ui.selection && typeof ui.selection.getSnapshot === 'function' ? ui.selection.getSnapshot() : null
      if (snap && snap.sessionId != null) return String(snap.sessionId)
      const ref = ui.mainReference
      if (ref && ref.sessionId != null) return String(ref.sessionId)
    }
    const native = dsmClientCtx.get('sessions')
    if (native && native.list && typeof native.list.getSnapshot === 'function') {
      const snap = native.list.getSnapshot()
      if (snap && snap.current != null) return String(snap.current)
    }
  } catch (e) { /* 服务不可用/字段不存在 */ }
  return null
}

const DSM_ACTIVE_HEARTBEAT_MS = 15000
const DSM_ACTIVE_MIN_REPORT_MS = 30000
let dsmLastActiveReport = { id: null, at: 0 }

/**
 * 上报当前会话。心跳（force=false）在「值没变 + 距上次不足 30s」时跳过网络请求；
 * force=true 用于移动前强制同步——用户在心跳间隔内刚切过会话时，host 手里还是旧值。
 */
async function reportActiveSession(force) {
  const id = dsmActiveSessionId()
  const now = Date.now()
  if (!force && id === dsmLastActiveReport.id && now - dsmLastActiveReport.at < DSM_ACTIVE_MIN_REPORT_MS) return
  dsmLastActiveReport = { id, at: now }
  try {
    await postJSON('/archived-sessions/active-session', { clientId: DSM_CLIENT_ID, sessionId: id })
  } catch (e) { /* host 未就绪 / 路由缺失：静默，下个心跳再试 */ }
}

// 移动类请求：先同步一次活跃会话，再发真正的移动请求。否则 host 拿旧值放行，
// 移动中的会话恰好是用户刚切过去的那个（写锁持有 → 只能排队，UI 上表现为「排队」
// 而不是「已移动」——不算错，但用户点之前本可以选别的会话）。
async function postActiveAware(path, body) {
  await reportActiveSession(true).catch(() => null)
  return postJSON(path, body)
}

// 设置左导航图标。
//
// 0.2.2 起外壳声明了 `settings.section.icon` 槽，我们把自己的归档盒图标注册在
// 那里（见下方 `ArchiveBoxIcon` 与 apply 里的注册），外壳就**根本没有** fallback
// 齿轮可渲染——一个图标，不是两个。
//
// 下面这段 CSS 只服务 0.2.2 之前的外壳：那时没有逐 section 的图标字段，只能把
// 我们的行按可见文案标记出来，再用遮罩盖掉原生齿轮。这里有两个必须注意的点：
//   1. 原生图标**不是** button 的直接子节点，0.2.2 把它包进了
//      `<span class="navIcon">`，所以老写法 `> svg:first-child` 一个都匹配不到，
//      齿轮留了下来、与我们的遮罩并排显示（就是「设置里有两个 logo」）。
//      改为匹配任意后代 `svg`，并排除掉我们自己那颗（带 `data-dsm-nav-icon`）。
//   2. 遮罩用 `:not(:has(...))` 兜住：只有确认没有挂上我们的图标时才画，
//      两套方案永远不会同时出现。
const NAV_CSS = `
[data-dsh-nav-sessions] svg:not([data-dsm-nav-icon]) { display: none; }
[data-dsh-nav-sessions]:not(:has([data-dsm-nav-icon]))::before {
  content: ''; flex: none; width: 16px; height: 16px; background: currentColor;
  -webkit-mask: url("data:image/svg+xml,%3Csvg%20xmlns%3D'http://www.w3.org/2000/svg'%20width%3D'24'%20height%3D'24'%20viewBox%3D'0%200%2024%2024'%20fill%3D'none'%20stroke%3D'black'%20stroke-width%3D'2'%20stroke-linecap%3D'round'%20stroke-linejoin%3D'round'%3E%3Cpath%20d%3D'M21%208v13H3V8'/%3E%3Cpath%20d%3D'M1%203h22v5H1z'/%3E%3Cpath%20d%3D'M10%2012h4'/%3E%3C/svg%3E") center / contain no-repeat;
  mask: url("data:image/svg+xml,%3Csvg%20xmlns%3D'http://www.w3.org/2000/svg'%20width%3D'24'%20height%3D'24'%20viewBox%3D'0%200%2024%2024'%20fill%3D'none'%20stroke%3D'black'%20stroke-width%3D'2'%20stroke-linecap%3D'round'%20stroke-linejoin%3D'round'%3E%3Cpath%20d%3D'M21%208v13H3V8'/%3E%3Cpath%20d%3D'M1%203h22v5H1z'/%3E%3Cpath%20d%3D'M10%2012h4'/%3E%3C/svg%3E") center / contain no-repeat;
}
`

// 设置左导航里属于本插件的图标（归档盒）。与上面遮罩用的是同一套路径数据，
// 所以旧版（遮罩）与新壳（真 SVG）看到的是同一个形状。
//
// 槽签名为 `{ size, active }`，`size` 以像素为单位；这里刻意不因 `active` 改变
// 形状或粗细——外壳自己负责选中态的背景，图标保持同一套视觉。
// 渲染计数：只有真正被外壳调用过，才说明「按 id 配对成功、fallback 齿轮没上场」。
// host 侧通过 /capabilities 的 clientUi.navIconRenders 读它——设置面板打开过一次
// 之后，这个数字恒 >= 1 且 `navFallback` 为 0，就是「一颗图标」的现场证据。
let dsmNavIconRenders = 0

function ArchiveBoxIcon({ size = 16 }) {
  dsmNavIconRenders++
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      data-dsm-nav-icon="" aria-hidden="true" focusable="false"
    >
      <path d="M21 8v13H3V8" />
      <path d="M1 3h22v5H1z" />
      <path d="M10 12h4" />
    </svg>
  )
}

function markSettingsNav() {
  const LABEL = '会话管理'
  let disposed = false
  let frame = 0
  const run = () => {
    frame = 0
    if (disposed) return
    // 廉价早退：设置面板没打开时整页只有一个 dialog 查询的开销，不遍历按钮。
    if (!document.querySelector('[role="dialog"]')) return
    const buttons = document.querySelectorAll('[role="dialog"] nav button')
    for (const b of buttons) {
      const t = (b.textContent || '').trim()
      if (t === LABEL) b.setAttribute('data-dsh-nav-sessions', '')
      else b.removeAttribute('data-dsh-nav-sessions')
    }
  }
  // rAF 合并：整页 MutationObserver 在一个渲染帧里可能触发成百上千次回调，
  // 每帧最多真正同步一次。
  const sync = () => { if (!frame && !disposed) frame = requestAnimationFrame(run) }
  run()
  // 刻意**不**监听 characterData：流式回复逐 token 改文本，会把整页观察器打成
  // 高频回调；导航按钮的标签只在 childList（面板重渲染）时变化，够用。
  const obs = new MutationObserver(sync)
  obs.observe(document.body, { childList: true, subtree: true })
  return () => {
    disposed = true
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    obs.disconnect()
    document.querySelectorAll('[data-dsh-nav-sessions]').forEach((e) => e.removeAttribute('data-dsh-nav-sessions'))
  }
}

function installSettingsNavIcons(ctx) {
  const styleEl = document.createElement('style')
  styleEl.textContent = NAV_CSS
  document.head.appendChild(styleEl)
  const dispose = markSettingsNav()
  ctx.effect(() => () => {
    dispose()
    if (styleEl.parentNode) styleEl.parentNode.removeChild(styleEl)
  })
}

function SessionPanel({ workspacesSvc }) {
  const [sessions, setSessions] = useState(null)
  const [workspaces, setWorkspaces] = useState([])
  const [capabilities, setCapabilities] = useState(null)
  const initialPrefs = useRef(loadPanelPrefs()).current
  // 注意：'storage' 已从可持久化取值中移除（它不再是视图），旧版残留的
  // filter='storage' 会自动回落到 'all'，避免落到一个已不存在的界面。
  const [filter, setFilter] = useState(() => ['all', 'active', 'archived', 'starred', 'empty', 'trash'].includes(initialPrefs.filter) ? initialPrefs.filter : 'all')
  // 低频分类折叠区：挂载时若选中的就是低频分类（偏好恢复/上次停留）则展开，
  // 保证激活 tab 始终可见；平时由箭头 hover/点按控制。
  const [moreOpen, setMoreOpen] = useState(() => ['starred', 'empty', 'trash'].includes(initialPrefs.filter))
  const [query, setQuery] = useState('')
  const [workspaceFilter, setWorkspaceFilter] = useState(() => initialPrefs.workspaceFilter || 'all')
  const [sortBy, setSortBy] = useState(() => ['newest', 'oldest', 'title'].includes(initialPrefs.sortBy) ? initialPrefs.sortBy : 'newest')
  const [selected, setSelected] = useState({})
  const [delTarget, setDelTarget] = useState(null)
  // issue #18 第 4 条：删除父会话默认连带回收它的子代理（生命周期绑定），
  // 取消勾选则保留——保留的子代理会落进「未归属子代理」卡片，仍可单独处理。
  const [cascadeSub, setCascadeSub] = useState(true)
  useEffect(() => { if (delTarget) setCascadeSub(true) }, [delTarget])
  const [confirmBatch, setConfirmBatch] = useState(false)
  const [batchMoveOpen, setBatchMoveOpen] = useState(false)
  const [busy, setBusy] = useState(null)
  const [openMove, setOpenMove] = useState(null)
  const [moveMode, setMoveMode] = useState('existing')
  const [targetWs, setTargetWs] = useState('')
  const [newPath, setNewPath] = useState('')
  const [error, setError] = useState(null)
  // 可重试的失败：{ run } —— run 是「把刚才那一步原样再做一次」的闭包。存对象
  // 而非裸函数，避免被 useState 当成更新函数吃掉。没有它时错误条的「重试」退回
  // 刷新列表（refresh）。
  const [retry, setRetry] = useState(null)
  const [toast, setToast] = useState(null)
  const [picking, setPicking] = useState(false)
  const [trash, setTrash] = useState([])
  // T2：待移动队列小节（D4 拍板随本期）——README 承诺了查看/取消，路由早就有，
  // 缺的只是入口。刷新尽力而为：失败=没队列，绝不打扰列表主流程。
  const [pendingQueue, setPendingQueue] = useState([])
  const cancelQueuedMove = async (sid) => {
    try {
      await postJSON('/archived-sessions/pending-moves/cancel', { sessionIds: [sid] })
      showToast('已取消排队，会话留在原工作区', 'ok')
      setPendingQueue((q) => q.filter((x) => String(x.sessionId) !== String(sid)))
    } catch (e) { showToast('取消失败：' + String((e && e.message) || e), 'err') }
  }
  const [trashBusy, setTrashBusy] = useState(null)
  const [trashSettings, setTrashSettings] = useState({ retentionDays: 0 })
  const [trashCheck, setTrashCheck] = useState(null)
  const [purgeTarget, setPurgeTarget] = useState(null)
  // issue #34：日志已不在盘上的幽灵条目，只能清理记录
  const [forgetTarget, setForgetTarget] = useState(null)
  const [details, setDetails] = useState({})
  const detailsAt = useRef({})
  const [openDetails, setOpenDetails] = useState(null)
  const [detailsLoading, setDetailsLoading] = useState(null)
  const [mdBusy, setMdBusy] = useState(null)
  const [zipOk, setZipOk] = useState(true)
  const [storage, setStorage] = useState(null)
  const [storageBusy, setStorageBusy] = useState(false)
  // 存储统计要 stat 每条会话日志，开销不小：面板默认收起、按需加载，
  // 且展开状态刻意不持久化——否则每次打开设置面板都会触发一次全量扫描。
  const [storageOpen, setStorageOpen] = useState(false)
  const [storageError, setStorageError] = useState(null)
  const [aa, setAa] = useState({ settings: { inactiveDays: 0, skipStarred: true }, lastRunAt: null, lastArchivedCount: 0 })
  const [aaOpen, setAaOpen] = useState(false)
  const [aaBusy, setAaBusy] = useState(false)
  const zipChecked = useRef(false)
  const [openMenu, setOpenMenu] = useState(null)
  const timer = useRef(null)
  // 存储面板关着时会话集合若发生变化，标脏；下次展开时再刷新，
  // 既不会显示过期数字，也避免每次 refresh 都白扫一遍全量日志。
  const storageDirty = useRef(false)
  const menuRef = useRef(null)
  const dialogRef = useRef(null)
  const [renderLimit, setRenderLimit] = useState(PANEL_RENDER_STEP)
  const loadMoreRef = useRef(null)
  const lastCheckedRef = useRef(null)
  const lastShiftRef = useRef(false)

  // 血缘分组（issue #6）：子代理折叠在父会话下。DSH 侧栏按设计不渲染子代理
  // 行（ui-subagent 明文 "omitted from the ordinary sidebar"），本面板是唯一
  // 能完整看到它们的地方，所以同一套「父 — 子」模型在这里落地：分组开启时
  // 子代理不再作为独立顶层卡片，而是折叠在父会话卡片下方。数据来自
  // sidebar-state 的官方 header 血缘字段（parentSession / origin），零解码。
  const [lineage, setLineage] = useState({})
  const [openKids, setOpenKids] = useState({})
  // 3.7.0 分支聚拢（D2/D4）：组展开态持久化（照侧栏 dsm-subs-open-v1 模式，数组键）。
  // 面板子代理折叠现状不持久化——不动它，避免两种语言互相牵连。
  const [openBranches, setOpenBranches] = useState(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dsm-branch-open-v1') || '[]')
      const o = {}
      for (const k of Array.isArray(v) ? v : []) if (typeof k === 'string') o[k] = true
      return o
    } catch (e) { return {} }
  })
  const toggleBranch = (rootId) => setOpenBranches((prev) => {
    const next = Object.assign({}, prev)
    if (next[rootId]) delete next[rootId]
    else next[rootId] = true
    try { localStorage.setItem('dsm-branch-open-v1', JSON.stringify(Object.keys(next))) } catch (e) {}
    return next
  })
  const [groupByLineage, setGroupByLineage] = useState(() => initialPrefs.groupByLineage !== false)
  // issue #18 第 1 条：父会话不在列表里的子代理收进一张「未归属子代理」卡片，
  // 展开态不持久化——默认收起，避免又一次把列表撑长。
  const [openOrphans, setOpenOrphans] = useState(false)

  // —— T4（3.7.0）标签 + 已存筛选 ——
  // 数据源纪律：卡片 chip、编辑 sheet 勾选、管理行用量、筛选下拉，一律以本
  // 地 assignments 乐观态为准（tags/list 全量 + 每次 /tags/set 采纳服务端回
  // 来的那一行）；/sessions 的 item.tags 只为筛选谓词供数，与 assignments
  // 同一次乐观写里成对更新，两者不可能漂移。tags/list 失败 = tagsReady 假：
  // chip 全隐藏、下拉与 ⋯ 菜单「标签」禁用（title 说原因），下次 refresh 再试。
  // 刻意不把 tagFilter 写进 localStorage 偏好：重启后若标签数据不可用，一个
  // 恢复出来的死筛选会把列表清成 0 行且无从解释——已存筛选功能才是持久组合
  // 的正规去处。
  const [tagDefs, setTagDefs] = useState([])
  const [assignments, setAssignments] = useState({})
  // 'loading'（首刷在途，中性文案）| 'ready' | 'failed'（tags/list 降级：chip
  // 全隐藏、下拉与 ⋯「标签」禁用，title 分别说「加载中」/「加载失败」）。
  const [tagsState, setTagsState] = useState('loading')
  const tagsReady = tagsState === 'ready'
  const [tagFilter, setTagFilter] = useState('')
  const [savedFilters, setSavedFilters] = useState([])
  const [openTags, setOpenTags] = useState(null)      // 展开标签编辑 sheet 的卡片 sessionId
  const [openTagMgr, setOpenTagMgr] = useState(false) // 标签管理 sheet
  const activeToolIdx = storageOpen ? 0 : openTagMgr ? 1 : aaOpen ? 2 : -1
  const prevToolIdxRef = useRef(-1)
  const segRef = useRef(null)
  const segThumbRef = useRef(null)
  const segBtnRefs = useRef([null, null, null])
  useLayoutEffect(() => {
    const thumb = segThumbRef.current
    if (!thumb) return
    const prev = prevToolIdxRef.current
    prevToolIdxRef.current = activeToolIdx
    if (activeToolIdx < 0) {
      thumb.style.opacity = '0'
      return
    }
    const btn = segBtnRefs.current[activeToolIdx]
    if (!btn) return
    const place = () => {
      thumb.style.width = btn.offsetWidth + 'px'
      thumb.style.transform = 'translateX(' + btn.offsetLeft + 'px)'
      thumb.style.opacity = '1'
    }
    if (prev < 0) {
      thumb.style.transition = 'none'
      place()
      thumb.getBoundingClientRect()
      thumb.style.transition = ''
    } else {
      place()
    }
  }, [activeToolIdx, storage, tagDefs.length, aa.settings.inactiveDays, tagsReady])
  useEffect(() => {
    const seg = segRef.current
    if (!seg || activeToolIdx < 0 || typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver(() => {
      const thumb = segThumbRef.current
      const btn = segBtnRefs.current[activeToolIdx]
      if (!thumb || !btn) return
      thumb.style.transition = 'none'
      thumb.style.width = btn.offsetWidth + 'px'
      thumb.style.transform = 'translateX(' + btn.offsetLeft + 'px)'
      thumb.getBoundingClientRect()
      thumb.style.transition = ''
    })
    ro.observe(seg)
    return () => ro.disconnect()
  }, [activeToolIdx])
  const [tagBusy, setTagBusy] = useState(null)        // 单会话写锁（sessionId）
  const [mgrBusy, setMgrBusy] = useState(false)       // 管理 sheet 写锁（全局一把）
  const [cardTagName, setCardTagName] = useState('')  // 卡内 sheet「新建标签并贴上」输入
  const [mgrTagName, setMgrTagName] = useState('')    // 管理 sheet 顶部新建输入
  const [renamingTagId, setRenamingTagId] = useState(null)
  const [renameTagValue, setRenameTagValue] = useState('')
  const [mergeTarget, setMergeTarget] = useState({})  // fromId -> toId（行内 select 值）
  const [saveFilterOpen, setSaveFilterOpen] = useState(false)
  const [saveFilterName, setSaveFilterName] = useState('')
  const [appliedSavedId, setAppliedSavedId] = useState('')
  const tagFilterRef = useRef('')
  tagFilterRef.current = tagFilter

  // 标签 id → 名字（chip 渲染与 sheet 共用；死 id 查不到名字 → 渲染层跳过，
  // 半删标签的幽灵绝不上屏）。
  const tagMap = useMemo(() => new Map(tagDefs.map((t) => [String(t.id), String(t.name)])), [tagDefs])
  // 用量统计：管理行上的「N 个会话」以 assignments 为准（与会话是否在当前
  // 列表无关——已归档/被筛掉的打标会话也要算进用量）。
  const tagUsage = useMemo(() => {
    const m = {}
    for (const ids of Object.values(assignments)) for (const id of (Array.isArray(ids) ? ids : [])) m[String(id)] = (m[String(id)] || 0) + 1
    return m
  }, [assignments])
  // 禁用态统一说人话：区分「还在加载」与「加载失败」两种 tagsReady=false。
  const tagsBlockedTitle = tagsState === 'failed'
    ? '标签数据未能加载，暂时无法使用标签功能（重新打开设置面板可重试）'
    : '标签数据加载中，稍候即可使用'

  // tags/list：与 pending-moves 同一先例——尽力而为的旁路读取，失败降级空表
  // 并置 tagsState='failed'，绝不打扰列表主流程的错误条。
  const loadTags = () => postJSON('/archived-sessions/tags/list', {})
    .then((r) => {
      const defs = (r && Array.isArray(r.tags)) ? r.tags : []
      setTagDefs(defs)
      setAssignments((r && r.assignments && typeof r.assignments === 'object' && !Array.isArray(r.assignments)) ? r.assignments : {})
      setTagsState('ready')
      // 死筛选自愈：标签被别的窗口删了，刷新后不能把列表永久卡在 0 行。
      const cur = tagFilterRef.current
      if (cur && !defs.some((t) => String(t.id) === cur)) setTagFilter('')
    })
    .catch(() => {
      setTagDefs([]); setAssignments({}); setTagsState('failed')
      if (tagFilterRef.current) setTagFilter('')
    })
  const loadSavedFilters = () => postJSON('/archived-sessions/filters/list', {})
    .then((r) => setSavedFilters((r && Array.isArray(r.items)) ? r.items : []))
    .catch(() => setSavedFilters([]))

  // 全量替换某会话的标签：先双写本地（assignments + 该行 item.tags），失败
  // 双双回滚；成功则采纳服务端响应里这一行的最终值（并发冲突以服务端为准，
  // 其它行不动——它们可能正被别的在途乐观操作编辑，下一次 refresh 全量收敛）。
  const setSessionTags = async (sid, nextIds) => {
    const key = String(sid)
    const prev = Array.isArray(assignments[key]) ? assignments[key].slice() : []
    if (prev.length === nextIds.length && prev.every((t, i) => String(t) === String(nextIds[i]))) return
    const writeLocal = (ids) => {
      setAssignments((a) => {
        const n = Object.assign({}, a)
        if (ids.length) n[key] = ids
        else delete n[key]
        return n
      })
      setSessions((s) => s && s.map((x) => (String(x.sessionId) === key ? Object.assign({}, x, { tags: ids }) : x)))
    }
    writeLocal(nextIds)
    setTagBusy(key)
    try {
      const r = await postJSON('/archived-sessions/tags/set', { sessionId: sid, tagIds: nextIds })
      const row = r && r.assignments && Array.isArray(r.assignments[key]) ? r.assignments[key].map(String) : nextIds.map(String)
      writeLocal(row)
    } catch (e) {
      writeLocal(prev)
      showToast('标签设置失败：' + String((e && e.message) || e), 'err')
    } finally {
      setTagBusy(null)
    }
  }

  // 勾选 toggle：从当前本地行推导全量替换列表（>10 个时服务端 409，回滚 +
  // 报错——v1 不在前端复刻上限校验，规则只有服务端一份事实源）。
  const toggleTagFor = (sid, tagId) => {
    if (tagBusy !== null) return
    const key = String(sid)
    const cur = Array.isArray(assignments[key]) ? assignments[key] : []
    const has = cur.some((t) => String(t) === String(tagId))
    const next = has ? cur.filter((t) => String(t) !== String(tagId)) : cur.concat(String(tagId))
    setSessionTags(sid, next)
  }

  // 卡内「新建标签并贴上」：create 成功即刻并入 tagDefs（chip 无需等整表刷新），
  // 再走同一 setSessionTags 乐观通道（写锁交给它收尾）；create 失败（重名/非法/
  // 超限）只 toast，服务端中文错误信息原样转达。
  const createTagAndAttach = async (sid) => {
    const name = cardTagName.trim()
    if (!name || tagBusy !== null) return
    setTagBusy(String(sid))
    let fresh = null
    try {
      const r = await postJSON('/archived-sessions/tags/create', { name })
      if (r && r.tag && r.tag.id != null) fresh = r.tag
      else throw new Error('服务端未返回新标签')
    } catch (e) {
      showToast('新建标签失败：' + String((e && e.message) || e), 'err')
    }
    if (!fresh) { setTagBusy(null); return }
    setTagDefs((d) => (d.some((t) => String(t.id) === String(fresh.id)) ? d : d.concat(fresh)))
    const cur = Array.isArray(assignments[String(sid)]) ? assignments[String(sid)].slice() : []
    setCardTagName('')
    await setSessionTags(sid, cur.concat(String(fresh.id)))
  }

  // —— 标签管理 sheet 的四个写操作 ——
  // 全部本地镜像 + toast（merge/delete 会顺带自愈筛选态：删掉正在筛的标签 →
  // 复位「全部」；并入 → 筛选跟着换成目标标签），下一次 refresh 全量收敛。

  const createTag = async () => {
    const name = mgrTagName.trim()
    if (!name || mgrBusy) return
    setMgrBusy(true)
    try {
      const r = await postJSON('/archived-sessions/tags/create', { name })
      if (r && r.tag && r.tag.id != null) {
        const fresh = r.tag
        setTagDefs((d) => (d.some((t) => String(t.id) === String(fresh.id)) ? d : d.concat(fresh)))
        setMgrTagName('')
      }
    } catch (e) {
      showToast('新建标签失败：' + String((e && e.message) || e), 'err')
    } finally {
      setMgrBusy(false)
    }
  }

  const commitTagRename = async (tag) => {
    const name = renameTagValue.trim()
    if (!name || mgrBusy) { setRenamingTagId(null); return }
    if (name === tag.name) { setRenamingTagId(null); return }
    setMgrBusy(true)
    try {
      await postJSON('/archived-sessions/tags/rename', { id: tag.id, name })
      setTagDefs((d) => d.map((t) => (String(t.id) === String(tag.id) ? Object.assign({}, t, { name }) : t)))
      setRenamingTagId(null)
    } catch (e) {
      showToast('重命名失败：' + String((e && e.message) || e), 'err')
    } finally {
      setMgrBusy(false)
    }
  }

  const deleteTag = async (tag) => {
    if (mgrBusy) return
    if (!window.confirm(tagDeleteConfirm(tag.name))) return
    setMgrBusy(true)
    try {
      await postJSON('/archived-sessions/tags/delete', { id: tag.id })
      const gone = String(tag.id)
      setTagDefs((d) => d.filter((t) => String(t.id) !== gone))
      setAssignments((a) => {
        const n = {}
        for (const [sid, ids] of Object.entries(a)) {
          const kept = (Array.isArray(ids) ? ids : []).filter((id) => String(id) !== gone)
          if (kept.length) n[sid] = kept
        }
        return n
      })
      // item.tags 同步剔除死 id（筛选谓词读它）——否则被删标签的行仍留在筛选
      // 结果里，与 chip 消失自相矛盾。
      setSessions((s) => s && s.map((x) => {
        const curT = Array.isArray(x.tags) ? x.tags : []
        if (!curT.some((id) => String(id) === gone)) return x
        return Object.assign({}, x, { tags: curT.filter((id) => String(id) !== gone) })
      }))
      // 红线：删掉正在筛选的标签 → 自动复位「全部」，绝不留下一个 0 行死筛选。
      if (tagFilterRef.current === gone) setTagFilter('')
      setMergeTarget((m) => { const n = Object.assign({}, m); delete n[gone]; return n })
    } catch (e) {
      showToast('删除标签失败：' + String((e && e.message) || e), 'err')
    } finally {
      setMgrBusy(false)
    }
  }

  const mergeTag = async (from) => {
    const toId = mergeTarget[String(from.id)]
    if (!toId || mgrBusy) return
    setMgrBusy(true)
    try {
      await postJSON('/archived-sessions/tags/merge', { fromId: from.id, toId })
      const gone = String(from.id)
      setTagDefs((d) => d.filter((t) => String(t.id) !== gone))
      // 本地镜像 = 宿主语义：成员行改挂目标标签并按 id 去重（同会话两标都打
      // 时并完只剩一个），目标行不动。
      setAssignments((a) => {
        const n = {}
        for (const [sid, ids] of Object.entries(a)) {
          const kept = []
          const seen = new Set()
          for (const id of (Array.isArray(ids) ? ids : [])) {
            const v = String(id) === gone ? String(toId) : String(id)
            if (seen.has(v)) continue
            seen.add(v)
            kept.push(v)
          }
          if (kept.length) n[sid] = kept
        }
        return n
      })
      if (tagFilterRef.current === gone) setTagFilter(String(toId))
      setMergeTarget((m) => { const n = Object.assign({}, m); delete n[gone]; return n })
      // 与 assignments 同步镜像 item.tags（筛选谓词读它）：含 fromId 的行改挂
      // 目标标签并按 id 去重——否则「按目标标签筛选」要等整表刷新才命中。
      setSessions((s) => s && s.map((x) => {
        const curT = Array.isArray(x.tags) ? x.tags : []
        if (!curT.some((id) => String(id) === gone)) return x
        const nextT = []
        const seenT = new Set()
        for (const id of curT) {
          const v = String(id) === gone ? String(toId) : String(id)
          if (seenT.has(v)) continue
          seenT.add(v)
          nextT.push(v)
        }
        return Object.assign({}, x, { tags: nextT })
      }))
      showToast(`已并入「${tagMap.get(String(toId)) || '目标标签'}」`)
    } catch (e) {
      showToast('合并标签失败：' + String((e && e.message) || e), 'err')
    } finally {
      setMgrBusy(false)
    }
  }

  // —— 已存筛选：保存 / 应用 / 删除 ——
  // payload 形状转换全部走 logic 的纯函数对（snapshotOf 落盘、shapeFromSaved
  // 读回），往返等值有单测锁着；非法字段回落默认并在 toast 里说清。

  const saveCurrentFilter = async () => {
    const name = saveFilterName.trim()
    if (!name || mgrBusy) return
    setMgrBusy(true)
    try {
      const r = await postJSON('/archived-sessions/filters/save', {
        name,
        filters: filterSnapshotOf({ filter, workspaceFilter, sortBy, tagFilter }),
      })
      if (r && r.item) setSavedFilters((l) => (l.some((x) => String(x.id) === String(r.item.id)) ? l : l.concat(r.item)))
      setSaveFilterOpen(false)
      setSaveFilterName('')
      showToast(`已保存筛选「${(r && r.item && r.item.name) || name}」`)
    } catch (e) {
      // 409 重名 / 409 上限 / 400 名字无效：服务端中文消息原样转达。
      showToast('保存筛选失败：' + String((e && e.message) || e), 'err')
    } finally {
      setMgrBusy(false)
    }
  }

  const applySavedFilter = (id) => {
    const key = String(id)
    setAppliedSavedId(key)
    if (!key) return
    const item = savedFilters.find((x) => String(x.id) === key)
    if (!item) return
    const shape = filterShapeFromSaved(item)
    // 形状合法但指向已消失的标签 / 工作区：纯函数无从得知活数据，这里对账
    // ——标签不可用（未加载或已删）就复位「全部」，避免应用出 0 行死筛选；
    // 工作区即便被删也保留原值（列表空是诚实结果，兜底 option 说明状态）。
    const tagUnavailable = !!shape.tag && (!tagsReady || !tagMap.has(shape.tag))
    const degraded = shape.degraded.slice()
    if (tagUnavailable) degraded.push('tag')
    setFilter(shape.view)
    clearSel()
    setConfirmBatch(false)
    if (shape.view === 'starred' || shape.view === 'empty' || shape.view === 'trash') setMoreOpen(true)
    setWorkspaceFilter(shape.workspace)
    setSortBy(shape.sort)
    setTagFilter(tagUnavailable ? '' : shape.tag)
    if (degraded.length) {
      const labels = { view: '视图', workspace: '工作区', sort: '排序', tag: '标签' }
      showToast(`已应用筛选「${item.name}」，但其中 ${[...new Set(degraded)].map((k) => labels[k] || k).join('、')} 条件已失效并回落默认`, 'err')
    }
  }

  const deleteSavedFilter = async (id) => {
    if (mgrBusy) return
    setMgrBusy(true)
    try {
      await postJSON('/archived-sessions/filters/delete', { ids: [id] })
      setSavedFilters((l) => l.filter((x) => String(x.id) !== String(id)))
      if (String(appliedSavedId) === String(id)) setAppliedSavedId('')
    } catch (e) {
      showToast('删除已存筛选失败：' + String((e && e.message) || e), 'err')
    } finally {
      setMgrBusy(false)
    }
  }

  const loadLineage = () => postJSON('/archived-sessions/sidebar-state', {})
    .then((r) => setLineage((r && r.lineage) || {}))
    .catch(() => {})

  // kind: 'ok'（默认）| 'err'。停留时长按**字数**给（logic.toastDurationFor）：
  // 固定 2.4s 对"排队/失败"这类几十字的文案根本读不完（用户 2026-09-10 反馈）；
  // 失败类再 +2s 并用警示色。任何提示都可以**点击立即关闭**，不必干等。
  const showToast = (msg, kind) => {
    if (timer.current) clearTimeout(timer.current)
    setToast({ msg, kind: kind === 'err' ? 'err' : 'ok' })
    timer.current = setTimeout(() => setToast(null), toastDurationFor(msg, kind))
  }

  // 版本徽章点击复制完整 buildStamp。webview 里 navigator.clipboard 可能缺失
  // 或被权限拒绝（此前失败被静默吞掉，用户以为按钮坏了）——失败落
  // execCommand 兜底；两条路都不通时至少把完整版本号亮在 toast 里。
  const copyBuildStamp = async () => {
    const full = String(capabilities && capabilities.buildStamp || '')
    if (!full) return
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(full)
        showToast('已复制完整版本号 ' + full, 'ok')
        return
      }
      throw new Error('clipboard unavailable')
    } catch (e) {
      try {
        const ta = document.createElement('textarea')
        ta.value = full
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(ta)
        if (!ok) throw new Error('execCommand failed')
        showToast('已复制完整版本号 ' + full, 'ok')
      } catch (e2) {
        showToast('复制失败，完整版本号：' + full, 'err')
      }
    }
  }

  // 点击行尾短 ID 复制完整会话 ID。clipboard API 优先（desktop/web 的页面都来自
  // localhost，属安全上下文），失败回退 execCommand；成功把短 ID 短暂换成「已复制」
  // 作就近反馈，两条路径全失败时把完整 ID 亮进 toast 供手抄（与上方徽章的失败终点
  // 同一思路）。
  const copiedTimer = useRef(null)
  const [copiedId, setCopiedId] = useState(null)
  const copySessionId = (id) => {
    const markCopied = () => {
      setCopiedId(id)
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopiedId(null), 1400)
    }
    const viaExecCommand = () => {
      try {
        const ta = document.createElement('textarea')
        ta.value = id
        ta.setAttribute('readonly', '')
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
        document.body.appendChild(ta)
        ta.select()
        const ok = document.execCommand('copy')
        ta.remove()
        if (ok) markCopied()
        else showToast('复制失败，完整 ID：' + id, 'err')
      } catch (e) { showToast('复制失败，完整 ID：' + id, 'err') }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(id).then(markCopied).catch(viaExecCommand)
    } else viaExecCommand()
  }

  const refresh = () => {
    setError(null)
    Promise.all([
      postJSON('/archived-sessions/sessions', {}),
      postJSON('/archived-sessions/workspaces', {}),
      postJSON('/archived-sessions/capabilities', {}),
    ])
      .then(([s, works, caps]) => {
        // Permanently-purged sessions must never re-appear here, even if DSH's
        // in-memory session index still lists them after the file was unlinked.
        const purged = dsmLoadPurged()
        const visible = (s.items || []).filter((x) => !purged.has(String(x.sessionId)))
        setSessions(visible)
        setWorkspaces(works.items || [])
        setCapabilities(caps || null)
        // 构建指纹打到控制台：面板行为与源码不一致时，第一件事就是核对这行——
        // host 端只在宿主启动时加载一次，不重启宿主看到的永远是旧代码。
        if (caps && caps.buildStamp) console.info('[dsh-sessions-manager] host build:', caps.buildStamp)
        setSelected({})
        setDelTarget(null)
        setConfirmBatch(false)
        loadLineage()
        if (!targetWs && works.items && works.items.length) setTargetWs(works.items[0].workspaceId)
        loadTrash()
        // T4：标签与已存筛选的旁路读取（与 pending-moves 同一先例：失败降级，
        // 不进主错误条）。
        loadTags()
        loadSavedFilters()
        postJSON('/archived-sessions/pending-moves', {}).then((q) => setPendingQueue((q && q.items) || [])).catch(() => {})
        // 会话集合变了：面板开着就同步刷新；关着则只标脏，等展开时再刷。
        if (storageOpen) loadStorage()
        else storageDirty.current = true
      })
      .catch((e) => setError(String((e && e.message) || e)))
  }

  useEffect(() => {
    refresh()
    return () => { if (timer.current) clearTimeout(timer.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // v3.6.2 #5：面板只在 mount 拉一次，预热窗口内打开 = 整列占位冻结到手点
  // 「重新加载」。这里挂一个 warm-done 钩子：host 预热从「在途」翻到「完成」
  // 的瞬间自动补一次刷新（标题/血缘/空白分类一起浮现）。空闲时该转换不发生，
  // 不引入任何周期性刷新。
  const refreshRef = useRef(null)
  refreshRef.current = refresh
  useEffect(() => dsmOnWarmDone(() => { if (refreshRef.current) refreshRef.current() }), [])
  // T2：侧栏适配器停用（或宿主未装侧栏）时，排队移动通知走面板 toast 通道。
  useEffect(() => dsmOnNotice((text, kind) => showToast(text, kind)), [])

  useEffect(() => {
    try { localStorage.setItem(PANEL_PREFS_KEY, JSON.stringify({ filter, workspaceFilter, sortBy, groupByLineage })) } catch (e) {}
  }, [filter, workspaceFilter, sortBy, groupByLineage])

  // 自动归档设置随面板加载一次（host 侧读取即触发每日检查）。
  // 存储统计刻意不在这里预取：它要 stat 每条日志，只在用户展开面板时才算。
  useEffect(() => {
    loadAutoArchive()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 收藏切换：乐观更新 + 失败回滚（star 是高频轻操作，不等网络往返）。
  const toggleStar = async (it) => {
    const next = !it.starred
    setSessions((s) => s && s.map((x) => (x.sessionId === it.sessionId ? { ...x, starred: next } : x)))
    try {
      await postJSON('/archived-sessions/star/set', { sessionId: it.sessionId, starred: next })
    } catch (e) {
      setSessions((s) => s && s.map((x) => (x.sessionId === it.sessionId ? { ...x, starred: !next } : x)))
      showToast('收藏失败：' + String((e && e.message) || e))
    }
  }

  // Markdown 导出：自有路由（/archived-sessions/export-md），blob 触发下载。
  const exportMarkdown = async (it) => {
    if (mdBusy) return
    setMdBusy(it.sessionId)
    try {
      const res = await fetch('/archived-sessions/export-md?sessionId=' + encodeURIComponent(it.sessionId))
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'dsh-session-' + it.sessionId + '.md'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      showToast('已导出 Markdown')
    } catch (e) {
      showToast('导出失败：' + String((e && e.message) || e))
    } finally {
      setMdBusy(null)
    }
  }

  // 官方 ZIP 导出预检（一次性）：后端不支持 raw artifacts 时返回 501，
  // 此时隐藏 ZIP 入口只留 Markdown（全局缓存，后端能力不会中途变）。
  // 探针用非法 id 走 HEAD：命中 501 = 不支持；404/400 = 路由活着且支持。
  useEffect(() => {
    if (openDetails === null || zipChecked.current) return
    zipChecked.current = true
    fetch('/api/session.export?sessionId=probe&includeDescendants=false', { method: 'HEAD' })
      .then((res) => setZipOk(res.status !== 501))
      .catch(() => setZipOk(true))
  }, [openDetails])

  // Close the ⋯ menu on outside click / Escape (no full-screen backdrop).
  useEffect(() => {
    if (openMenu === null) return
    const onDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setOpenMenu(null)
    }
    const onKey = (e) => { if (e.key === 'Escape') setOpenMenu(null) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [openMenu])

  useEffect(() => {
    if (!delTarget && !purgeTarget) return
    const previous = document.activeElement
    const onKey = (e) => {
      if (e.key === 'Escape') { setDelTarget(null); setPurgeTarget(null) }
    }
    document.addEventListener('keydown', onKey)
    requestAnimationFrame(() => dialogRef.current && dialogRef.current.querySelector('button')?.focus())
    return () => {
      document.removeEventListener('keydown', onKey)
      if (previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [delTarget, purgeTarget])

  const wsPath = (id) => {
    const w = workspaces.find((x) => x.workspaceId === id)
    return w ? w.path : ''
  }
  // 能力读取：优先 v3.5.2 规范键名，回退旧键名（旧 host / 缓存响应兼容）。
  const actionCapability = (name, legacy) => {
    const source = capabilities && capabilities.actions
    return (source && (source[name] || (legacy && source[legacy]))) || { available: false, reason: '正在检查当前 DSH 的兼容能力…' }
  }
  const canPurge = actionCapability('physicalPurge', 'purge')
  const canMove = actionCapability('relocateSession', 'move')
  const canRestoreTrash = actionCapability('restoreIndexedSession', 'restoreTrash')

  // issue #18 第 1 条：绑定子会话（子代理 / 0.3+ 旁支）不是「一条可管理的会话」，
  // 而是父会话的下属。先前它们以顶层行的形式混进「活动 / 全部」，一个重度的
  // 多代理工作日能攒出上百个「(无标题)」——计数、全选、批量操作全被它们污染。
  // 这里统一判定，表格计数与顶层行都用它排除；它们只出现在父会话的折叠徽标里。
  const isSubagentItem = useCallback((item) => {
    const li = item ? lineage[String(item.sessionId)] : null
    return isBoundChildInfo(li)
  }, [lineage])
  // 列表管线仍要拿到子代理行（折叠判定要用它们挂到父会话下），所以保留一份
  // 未过滤的集合；只有「计数 / 顶层行 / 全选」用 topOnly。
  const { archivedAll, activeAll, starredAll, emptyAll } = useMemo(() => ({
    archivedAll: sessions ? sessions.filter((x) => x.archived) : [],
    activeAll: sessions ? sessions.filter((x) => !x.archived) : [],
    starredAll: starredOf(sessions),
    // issue #6 之三：空白会话单分一类。空白判定来自宿主血缘快照（sizeBytes 阈值
    // 实测校准），与侧栏「空白」标记同源——两处永远不会各说各话。
    emptyAll: sessions ? sessions.filter((x) => { const li = lineage[String(x.sessionId)]; return !!(li && li.empty) }) : [],
  }), [sessions, lineage])
  // 血缘分组开着时，计数只算「能作为一行被操作的会话」。平铺模式保持原样
  // （用户显式选择与 DSH 原生一致的平铺视图）。
  const topOnly = useCallback((arr) => (groupByLineage ? arr.filter((x) => !isSubagentItem(x)) : arr), [groupByLineage, isSubagentItem])
  const archivedList = useMemo(() => topOnly(archivedAll), [topOnly, archivedAll])
  const activeList = useMemo(() => topOnly(activeAll), [topOnly, activeAll])
  const starredList = useMemo(() => topOnly(starredAll), [topOnly, starredAll])
  const emptyList = useMemo(() => topOnly(emptyAll), [topOnly, emptyAll])
  // 「全部」计数：血缘分组下同样只算能作为一行的会话（子代理在父行徽标里）。
  const totalTopCount = useMemo(() => topOnly(sessions || []).length, [topOnly, sessions])
  const list = useMemo(() => {
    if (filter === 'trash') return []
    // 注意用 *All（含子代理）：列表管线要靠它们把子代理挂到父会话下；排除子代理
    // 发生在折叠之后的顶层行与计数（见 isSubagentItem / topOnly）。
    const base = filter === 'archived' ? archivedAll : filter === 'active' ? activeAll : filter === 'starred' ? starredAll : filter === 'empty' ? emptyAll : sessions || []
    // T4 标签筛选（单选，v1 不追多选 AND——理由见 logic.applyTagFilter）：在
    // 搜索/工作区之前先按标签收敛；''/未就绪时谓词原样返回，行为与旧版一致。
    const tagPassed = applyTagFilter(base, tagsReady ? tagFilter : '')
    const needle = query.trim().toLocaleLowerCase()
    const filtered = tagPassed.filter((item) => {
      // issue #29：工作区口径收在 logic.matchWorkspaceFilter 里（全部 / 未分组 /
      // 工作区已删 / 具体路径）。原先是路径精确相等，空路径的会话只能靠「全部」看。
      if (!matchWorkspaceFilter(item, workspaceFilter)) return false
      if (!needle) return true
      // v3.6.2 #6：占位标题的会话按「有效标题」（列表值 → 侧栏权威回落）匹配，
      // 预热补齐但面板未刷新时也能按关键词搜到。
      return [effectiveTitleOf(item, dsmAuthoritativeTitles), item.sessionId, item.workspaceTitle, item.workspacePath].some((value) => String(value || '').toLocaleLowerCase().includes(needle))
    })
    return [...filtered].sort((a, b) => {
      if (sortBy === 'oldest') return Number(a.createdAt || 0) - Number(b.createdAt || 0)
      if (sortBy === 'title') return effectiveTitleOf(a, dsmAuthoritativeTitles).localeCompare(effectiveTitleOf(b, dsmAuthoritativeTitles), 'zh-CN')
      return Number(b.createdAt || 0) - Number(a.createdAt || 0)
    })
  }, [sessions, archivedAll, activeAll, starredAll, emptyAll, filter, query, workspaceFilter, sortBy, tagFilter, tagsReady])
  const selIds = Object.keys(selected).filter((k) => selected[k])
  // 「回收站」是独立视图，不共用会话列表。
  const showSessionList = filter !== 'trash'

  // 血缘分组：把绑定子会话（origin === 'subagent' | 'side'，0.3+ 含旁支）挂到
  // 父会话卡片下（可嵌套到孙代）。父会话不在当前列表里（被筛选掉 / 已删除 /
  // 跨组）时子会话保持顶层，保证「搜得到就一定看得见」，不会因为折叠而消失。
  // 3.7.0 分支聚拢：先子代理折叠、后分支聚拢（foldBranches 的输入契约——顺序反了
  // 会让分支父行的子代理变孤儿弹回顶层）。链式分支拍平进同一组；缺失父出
  // 「来源：<短ID>」合成头；「一行不丢」由纯函数守恒不变量保证。
  const { topList, kidsOf, foldedCount, branchGroupsOf, branchFolded, branchGroupCount, orphanSubagents } = useMemo(() => {
    if (!groupByLineage) return { topList: list, kidsOf: new Map(), foldedCount: 0, branchGroupsOf: new Map(), branchFolded: 0, branchGroupCount: 0, orphanSubagents: [] }
    const kids = foldSubagents(list, lineage)
    const br = foldBranches(kids.topList, lineage)
    // issue #18 第 1 条：分支聚拢不会动子代理（branchParentOf 明确挡掉），所以
    // 走到这里还留在顶层的子代理 = 父会话不在当前列表（已删除 / 已归档 / 被筛选）。
    // 它们先前就地平铺成「(无标题)」行；现在收进一张「未归属子代理」卡片，
    // 既不污染列表，也不会丢（展开仍可打开 / 归档 / 删除）。
    const { rows, orphans } = foldOrphanSubagents(br.topList, lineage)
    return { topList: rows, kidsOf: kids.kidsOf, foldedCount: kids.foldedCount, branchGroupsOf: br.branchGroupsOf, branchFolded: br.foldedCount, branchGroupCount: br.groupCount, orphanSubagents: orphans }
  }, [list, lineage, groupByLineage])
  // 折叠汇总文案的名词：纯子代理 / 纯旁支 / 混合（0.3+）。
  const foldedNoun = useMemo(() => {
    const all = []
    for (const kids of kidsOf.values()) all.push(...kids)
    const kind = kidsKindOf(all, lineage)
    return kind === 'side' ? '旁支' : kind === 'mixed' ? '子会话' : '子代理'
  }, [kidsOf, lineage])
  const { items: visibleTopList, hasMore: hasMoreRows, remaining: remainingRowCount } = useMemo(
    () => visibleSlice(topList, renderLimit),
    [topList, renderLimit],
  )
  useEffect(() => {
    setRenderLimit(PANEL_RENDER_STEP)
  }, [filter, query, workspaceFilter, tagFilter, sortBy, groupByLineage])
  useEffect(() => {
    const el = loadMoreRef.current
    if (!el || !hasMoreRows || typeof IntersectionObserver !== 'function') return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setRenderLimit((n) => n + PANEL_RENDER_STEP)
      }
    }, { rootMargin: '180px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasMoreRows, visibleTopList.length])
  // D5：query 命中折叠组内成员（或子代理）→ 渲染层强制展开——「看得见才搜得到」。
  const matchIds = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    if (!needle) return null
    return new Set((sessions || [])
      .filter((item) => [effectiveTitleOf(item, dsmAuthoritativeTitles), item.sessionId, item.workspaceTitle, item.workspacePath]
        .some((v) => String(v || '').toLocaleLowerCase().includes(needle)))
      .map((i) => String(i.sessionId)))
  }, [sessions, query])
  const kidsHit = (parentId) => !!(matchIds && (kidsOf.get(String(parentId)) || []).some((k) => matchIds.has(String(k.sessionId))))
  const branchHit = (rootId) => !!(matchIds && (branchGroupsOf.get(String(rootId)) || []).some((m) => matchIds.has(String(m.sessionId))))
  // 搜索命中未归属子代理 → 强制展开那张卡片（「看得见才搜得到」同样适用）。
  const orphanHit = !!(matchIds && orphanSubagents.some((k) => matchIds.has(String(k.sessionId))))
  const orphanOpen = openOrphans || orphanHit
  const syntheticCount = groupByLineage ? topList.reduce((n, it) => n + (it && it.syntheticRoot ? 1 : 0), 0) : 0

  // 子代理折叠分两个部件，各自贴在它该在的位置：
  //   kidsBadge   —— 标题行内，紧跟会话标题，是「这个会话有 N 个子代理」的身份
  //                  标记（贴在卡片底部会显得像多出的一块，没有归属）；
  //   renderKids  —— 展开时的子列表，用竖线挂在父卡片内容左边缘下方。
  const kidsBadge = (sessionId) => {
    if (!groupByLineage) return null
    const kids = kidsOf.get(String(sessionId)) || []
    if (!kids.length) return null
    const open = !!openKids[sessionId] || kidsHit(sessionId)
    const kind = kidsKindOf(kids, lineage)
    const noun = kind === 'side' ? '旁支' : kind === 'mixed' ? '子会话' : '子代理'
    return (
      <button
        type="button"
        className="dsm-kids-toggle"
        aria-expanded={open}
        title={(open ? '收起' : '展开') + ' ' + kids.length + ' 个' + noun}
        onClick={() => setOpenKids((s) => ({ ...s, [sessionId]: !s[sessionId] }))}
      >
        {open ? '▾' : '▸'} {kids.length} {noun}
      </button>
    )
  }

  // issue #6 之二/之三：面板侧的分支与空白视觉信号（侧栏已有同源 chip/tag）。
  // 分支标记 hover 说明来源；空白标记提示去「空白」分类清理。
  // 父会话标题查找走一次性 Map（sessions 会到几百条，每卡片 find 是 O(n²)）。
  const sessionsById = useMemo(() => new Map((sessions || []).map((x) => [String(x.sessionId), x])), [sessions])
  // issue #18 第 4 条：删除确认框里的「连同 N 个子会话」。按官方血缘字段递归数
  // 一遍（只有对话框打开时才计算一次，列表渲染路径不承担这个成本）。
  // 0.3+ 旁支与子代理同样绑定源会话，一并计入；hasSide 供文案选词。
  const delCascade = useMemo(() => {
    if (!delTarget) return { count: 0, hasSide: false }
    const childMap = new Map()
    for (const [id, li] of Object.entries(lineage || {})) {
      if (!isBoundChildInfo(li) || !li.parentSession) continue
      const p = String(li.parentSession)
      if (!childMap.has(p)) childMap.set(p, [])
      childMap.get(p).push(String(id))
    }
    const seen = new Set([String(delTarget.sessionId)])
    const queue = [String(delTarget.sessionId)]
    let n = 0
    let hasSide = false
    while (queue.length) {
      const cur = queue.shift()
      for (const kid of childMap.get(cur) || []) {
        if (seen.has(kid)) continue
        seen.add(kid); n++; queue.push(kid)
        const li = lineage[kid]
        if (li && li.origin === 'side') hasSide = true
      }
    }
    return { count: n, hasSide }
  }, [delTarget, lineage])
  const delCascadeCount = delCascade.count
  // 未归属卡片的构成名词：纯子代理 / 纯旁支 / 混合（0.3+）。
  const orphanNoun = useMemo(() => {
    const kind = kidsKindOf(orphanSubagents, lineage)
    return kind === 'side' ? '旁支' : kind === 'mixed' ? '子会话' : '子代理'
  }, [orphanSubagents, lineage])
  const branchBadge = (sessionId) => {
    const li = lineage[String(sessionId)]
    if (isBoundChildInfo(li) || !li || !li.parentSession) return null
    const parent = sessionsById.get(String(li.parentSession))
    const label = parent && parent.title ? `分支于：${parent.title}` : `分支会话（来源：${shortId(li.parentSession)}）`
    return <span className="dsm-branch-chip" title={label}>⑂ 分支</span>
  }
  const emptyBadge = (sessionId) => {
    const li = lineage[String(sessionId)]
    if (!li || !li.empty) return null
    return <span className="dsm-empty-chip" title="无内容的空白会话">空白</span>
  }

  // T4 卡片标签 chips：分支/空白 chip 之后，每卡最多 3 个 +「+N」计数。
  // 数据走本地 assignments（tags/list 失败 = 空表 = 不显示，符合降级红线）；
  // 死 id（标签被别处删）查不到名字 → 跳过，幽灵绝不上屏。+N 的 title 列全名。
  const tagChips = (sessionId) => {
    if (!tagsReady) return null
    const ids = Array.isArray(assignments[String(sessionId)]) ? assignments[String(sessionId)] : []
    const names = []
    for (const id of ids) { const n = tagMap.get(String(id)); if (n) names.push(n) }
    if (!names.length) return null
    const shown = names.slice(0, 3)
    const rest = names.slice(3)
    return (
      <>
        {shown.map((n, i) => <span key={i} className="dsm-tagchip" title={'标签：' + n}>{n}</span>)}
        {rest.length > 0 && <span className="dsm-tagchip dsm-tagchip-more" title={'另有标签：' + rest.join('、')}>+{rest.length}</span>}
      </>
    )
  }

  const renderKids = (parentId, depth) => {
    const kids = kidsOf.get(String(parentId)) || []
    if (!kids.length || !(openKids[parentId] || kidsHit(parentId))) return null
    return (
      <div className="dsm-kids">
        {kids.map((k) => {
          const li = lineage[String(k.sessionId)]
          const isSide = !!(li && li.origin === 'side')
          const rowNoun = isSide ? '旁支' : '子代理'
          return (
            <div className="dsm-kid" key={k.sessionId}>
              <div className="dsm-kid-row">
                <span className="dsm-kid-name" title={k.title || k.sessionId}>{k.title || '(无标题)'}</span>
                {isSide && <span className="dsm-branch-chip" title="从父会话分叉出的旁支对话（DSH 0.3+），生命周期跟随父会话">⑂ 旁支</span>}
                <span className="dsm-kid-meta">{k.archived ? '已归档' : '活动'}{fmtDate(k.createdAt) ? ` · ${fmtDate(k.createdAt)}` : ''}</span>
                <span className="dsm-kid-acts">
                  <button type="button" className="archv-btn" disabled={busy !== null} title={'切换到这个' + rowNoun + '会话（设置面板挡着会话区，关掉即可看到）'} onClick={async () => {
                    const name = k.title || (String(k.sessionId).slice(0, 8) + '…')
                    const res = await dsmOpenSessionById(k.sessionId, parentId, isSide ? 'side' : '')
                    const msg = openSubagentToast(res, name, 'panel', isSide ? 'side' : '')
                    showToast(msg.text, msg.kind)
                  }}>打开</button>
                  <button type="button" className="archv-btn" disabled={busy !== null} onClick={() => act(k.archived ? 'restore' : 'archive', k)}>{k.archived ? '恢复' : '归档'}</button>
                  <button type="button" className="archv-btn archv-del" disabled={busy !== null} title="移入回收站，可在回收站恢复" onClick={() => setDelTarget(k)}>删除</button>
                </span>
              </div>
              {(depth || 0) < 4 && renderKids(k.sessionId, (depth || 0) + 1)}
            </div>
          )
        })}
      </div>
    )
  }

  // 分支组头徽标 + 组列表：完整复用子代理折叠的语言（.dsm-kids-toggle / .dsm-kids
  // 竖线），成员行照抄子代理子行——打开走 dsmOpenSessionById（成员各自的直接父，
  // 官方地址契约），归档/删除同权。成员自己的 kidsBadge/分支 chip 保留在行内。
  const branchGroupBadge = (sessionId) => {
    if (!groupByLineage) return null
    const members = branchGroupsOf.get(String(sessionId)) || []
    if (!members.length) return null
    const open = !!openBranches[sessionId] || branchHit(sessionId)
    return (
      <button
        type="button"
        className="dsm-kids-toggle"
        aria-expanded={open}
        title={(open ? '收起 ' : '展开 ') + members.length + ' 个分支会话'}
        onClick={() => toggleBranch(sessionId)}
      >
        {open ? '▾' : '▸'} {members.length} 分支
      </button>
    )
  }
  const renderBranchGroup = (rootId) => {
    const members = branchGroupsOf.get(String(rootId)) || []
    if (!members.length || !(openBranches[rootId] || branchHit(rootId))) return null
    return (
      <div className="dsm-kids" aria-label="分支会话">
        {members.map((k) => (
          <div className="dsm-kid" key={k.sessionId}>
            <div className="dsm-kid-row">
              <span className="dsm-kid-name" title={k.title || k.sessionId}>{k.title || '(无标题)'}</span>
              {branchBadge(k.sessionId)}
              {emptyBadge(k.sessionId)}
              {kidsBadge(k.sessionId)}
              <span className="dsm-kid-meta">{k.archived ? '已归档' : '活动'}{fmtDate(k.createdAt) ? ` · ${fmtDate(k.createdAt)}` : ''}</span>
              <span className="dsm-kid-acts">
                <button type="button" className="archv-btn" disabled={busy !== null} title="切换到这个分支会话（设置面板挡着会话区，关掉即可看到）" onClick={async () => {
                  const name = k.title || (String(k.sessionId).slice(0, 8) + '…')
                  const li = lineage[String(k.sessionId)]
                  const res = await dsmOpenSessionById(k.sessionId, (li && li.parentSession) || rootId, (li && li.origin) || '')
                  const msg = openSubagentToast(res, name, 'panel', (li && li.origin) || '')
                  showToast(msg.text, msg.kind)
                }}>打开</button>
                <button type="button" className="archv-btn" disabled={busy !== null} onClick={() => act(k.archived ? 'restore' : 'archive', k)}>{k.archived ? '恢复' : '归档'}</button>
                <button type="button" className="archv-btn archv-del" disabled={busy !== null} title="移入回收站，可在回收站恢复" onClick={() => setDelTarget(k)}>删除</button>
              </span>
            </div>
            {renderKids(k.sessionId, 1)}
          </div>
        ))}
      </div>
    )
  }

  const toggle = (id, shiftKey = false) => {
    const sid = String(id)
    const nextVal = !selected[sid]
    if (shiftKey && lastCheckedRef.current) {
      const span = rangeSelectIds(topList, lastCheckedRef.current, sid)
      setSelected((s) => {
        const next = { ...s }
        for (const k of span) next[k] = nextVal
        return next
      })
    } else {
      setSelected((s) => ({ ...s, [sid]: nextVal }))
    }
    lastCheckedRef.current = sid
  }
  const clearSel = () => { lastCheckedRef.current = null; setSelected({}) }
  const selectableIds = useMemo(
    () => topList.filter((x) => x && x.sessionId != null && !x.syntheticRoot).map((x) => String(x.sessionId)),
    [topList],
  )
  const allSelected = selectableIds.length > 0 && selectableIds.every((sid) => !!selected[sid])
  // issue #18 第 3 条：全选只选「当前列表里真正占据一行、且能单独勾选」的会话。
  // 旧实现遍历的是过滤后的原始 list（含被折叠的子代理、被聚拢的分支成员、
  // 合成头），于是全选会在界面上看不出任何变化的情况下选中一批不可见会话——
  // 用户只能靠「取消全选」撤销，批量归档/删除会打到自己没看见的东西。
  const selectAll = () => {
    if (allSelected) { clearSel(); return }
    const o = {}
    for (const sid of selectableIds) o[sid] = true
    setSelected(o)
  }
  const hasActiveFilters = !!(query || workspaceFilter !== 'all' || tagFilter || appliedSavedId)
  const resetFilters = () => {
    setQuery('')
    setWorkspaceFilter('all')
    setTagFilter('')
    setAppliedSavedId('')
  }

  const act = (action, it) => {
    if (busy) return
    setBusy(it.sessionId)
    postJSON('/archived-sessions/' + action, { sessionId: it.sessionId })
      .then(() => {
        setBusy(null)
        const n = it.title || it.sessionId
        showToast(action === 'archive' ? `已归档「${n}」` : `已恢复「${n}」`)
        // 单条归档/恢复只是成员标记翻转：本地更新即可，不走整表 refresh
        //（refresh 会清空多选状态；host 侧缓存已把列表成本压到 stat 级别）。
        setSessions((s) => s && s.map((x) => (x.sessionId === it.sessionId ? { ...x, archived: action === 'archive' } : x)))
      })
      .catch((e) => { setBusy(null); setError(String((e && e.message) || e)) })
  }

  const doDeleteConfirmed = () => {
    if (!delTarget || busy) return
    setBusy(delTarget.sessionId)
    postJSON('/archived-sessions/delete', { sessionId: delTarget.sessionId, cascadeSubagents: cascadeSub })
      .then((r) => {
        setBusy(null)
        const n = delTarget.title || delTarget.sessionId
        const cascaded = Number((r && r.cascaded) || 0)
        showToast(`已删除 ${n}${cascaded ? `（连同 ${cascaded} 个${cascadeNoun(lineage, r && r.cascadedIds)}会话）` : ''}（已移入回收站）`)
        const gone = new Set([String(delTarget.sessionId), ...((r && r.cascadedIds) || []).map(String)])
        setDelTarget(null)
        // 删除进入回收站：本地移除这些行（含被连带回收的子代理）+ 单刷回收站，
        // 不整表 refresh——refresh 会清空多选状态。
        setSessions((s) => s && s.filter((x) => !gone.has(String(x.sessionId))))
        loadTrash()
        dsmLoadTrashIds()
      })
      .catch((e) => { setBusy(null); setDelTarget(null); setError(String((e && e.message) || e)) })
  }

  const loadTrash = () => {
    postJSON('/archived-sessions/trash/list', {})
      .then((r) => { setTrash(r.items || []); setTrashSettings(r.settings || { retentionDays: 0 }) })
      .catch(() => {})
  }

  const updateRetention = (days) => {
    setTrashBusy('__settings')
    postJSON('/archived-sessions/trash/settings', { retentionDays: Number(days) })
      .then((r) => { setTrashBusy(null); setTrashSettings(r.settings); showToast('已更新自动清理策略') })
      .catch((e) => { setTrashBusy(null); setError(String((e && e.message) || e)) })
  }

  const verifyTrash = (silent) => {
    setTrashBusy('__verify')
    postJSON('/archived-sessions/trash/verify', {})
      .then((r) => {
        setTrashBusy(null); setTrashCheck(r)
        if (silent) return
        if (r.missing) showToast(`发现 ${r.missing} 条日志缺失`)
        else if (r.unverified) showToast(`${r.unverified} 条日志位置由当前 Runtime 管理，无法直接核验`)
        else showToast('回收站校验通过')
      })
      .catch((e) => { setTrashBusy(null); if (!silent) setError(String((e && e.message) || e)) })
  }

  // 进回收站自动静默核验一次，否则「仅移除记录」入口要用户先手点校验才出现
  useEffect(() => {
    if (filter === 'trash' && !trashCheck && trash.length > 0) verifyTrash(true)
  }, [filter, trash.length])

  // 存储占用分析：只读聚合（按工作区排行 + 最大的会话）。按需调用，不在面板加载时预取。
  const loadStorage = () => {
    setStorageBusy(true)
    setStorageError(null)
    postJSON('/archived-sessions/storage', { topN: 10 })
      .then((r) => { setStorageBusy(false); setStorage(r); storageDirty.current = false })
      // 错误留在面板内自行重试，不冒泡成整个设置面板的错误条。
      .catch((e) => { setStorageBusy(false); setStorageError(String((e && e.message) || e)) })
  }

  // 自动归档设置。一次纯读取会顺带让 host 跑一遍每日检查（host 侧按天节流）。
  const applyAa = (r) => setAa({ settings: r.settings || { inactiveDays: 0, skipStarred: true }, lastRunAt: r.lastRunAt ?? null, lastArchivedCount: r.lastArchivedCount || 0 })

  const loadAutoArchive = () => {
    postJSON('/archived-sessions/auto-archive/settings', {})
      .then(applyAa)
      .catch(() => {})
  }

  const updateAutoArchive = (patch) => {
    if (aaBusy) return
    setAaBusy(true)
    postJSON('/archived-sessions/auto-archive/settings', patch)
      .then((r) => { setAaBusy(false); applyAa(r); showToast('已更新自动归档策略') })
      .catch((e) => { setAaBusy(false); setError(String((e && e.message) || e)) })
  }

  const runAutoArchive = () => {
    if (aaBusy) return
    setAaBusy(true)
    postJSON('/archived-sessions/auto-archive/run', {})
      .then((r) => {
        setAaBusy(false)
        applyAa(r)
        const n = r.archived || 0
        if (r.skipped === 'disabled') showToast('自动归档未启用')
        else { showToast(`已自动归档 ${n} 个会话`); if (n > 0) refresh() }
      })
      .catch((e) => { setAaBusy(false); setError(String((e && e.message) || e)) })
  }

  const restoreTrash = (sid) => {
    if (trashBusy) return
    setTrashBusy(sid)
    postJSON('/archived-sessions/trash/restore', { sessionId: sid })
      .then((r) => {
        setTrashBusy(null)
        // 绑定子会话随父会话一起回来时如实说明，避免用户以为只恢复了一条。
        const cascaded = Number((r && r.cascaded) || 0)
        const base = r && r.workspaceGone ? '已恢复会话（原工作区已删除，会话暂归「未分组」）' : '已恢复会话'
        const noun = cascadeNoun(lineage, ((r && r.cascadedResults) || []).map((x) => x && x.sessionId))
        showToast(base + (cascaded ? `，连同 ${cascaded} 个${noun}会话` : ''))
        loadTrash()
        refresh()
      })
      .catch((e) => { setTrashBusy(null); setError(String((e && e.message) || e)) })
  }
  // 只移除记录：服务端会再确认一次「日志确实不存在」，还在盘上就拒绝
  const forgetTrash = (sid) => {
    if (trashBusy) return
    setTrashBusy(sid)
    postJSON('/archived-sessions/trash/forget', { sessionIds: [sid] })
      .then((r) => {
        setTrashBusy(null)
        const row = (r.results || [])[0]
        if (!row || !row.ok) {
          setForgetTarget(null)
          setError((row && row.error) || '移除记录失败')
          setTrashCheck(null)
          return
        }
        setForgetTarget(null)
        setTrashCheck(null)
        showToast('已移除记录（未删除任何文件）')
        dsmMarkPurged([sid]); dsmLoadTrashIds(); loadTrash()
      })
      .catch((e) => { setTrashBusy(null); setForgetTarget(null); setError(String((e && e.message) || e)) })
  }
  const purgeTrash = (sid) => {
    if (trashBusy) return
    setTrashBusy(sid)
    setError(null)
    setRetry(null)
    postJSON('/archived-sessions/trash/purge', { sessionId: sid })
      .then((r) => {
        setTrashBusy(null)
        dsmMarkPurged([sid]); dsmLoadTrashIds(); loadTrash()
        const failedKids = (r && Array.isArray(r.cascadedFailed)) ? r.cascadedFailed : []
        if (failedKids.length) {
          setError(`主会话已删除，但 ${failedKids.length} 个子会话删除失败：${failedKids[0].error || failedKids[0].sessionId}`)
          setRetry({ run: () => purgeAllTrash(failedKids.map((f) => f.sessionId)) })
        } else {
          showToast('已彻底删除')
          setRetry(null)
        }
      })
      .catch((e) => {
        setTrashBusy(null)
        const msg = String((e && e.message) || e)
        // issue #34：日志已经不在磁盘上时，彻底删除必然失败。把出口指出来，
        // 否则用户会一直卡在这条既删不掉也恢复不了的记录上。
        if ((e && e.code === 'DSM_SESSION_LOG_MISSING') || /物理日志位置/.test(msg)) {
          setTrashCheck(null)
          setError(`${msg}。这条记录可在校验后用「仅移除记录」清理，不会删除任何文件。`)
          setRetry(null)
          return
        }
        setError(msg)
        setRetry(e && e.code === BUSY_CODE ? { run: () => purgeTrash(sid) } : null)
      })
  }
  const purgeAllTrash = (retryIds) => {
    const all = (Array.isArray(retryIds) && retryIds.length) ? retryIds : trash.map((t) => t.sessionId)
    if (trashBusy || !all.length) return
    setTrashBusy('__all')
    setError(null)
    setRetry(null)
    postJSON('/archived-sessions/trash/purge-many', { sessionIds: all })
      .then((result) => {
        setTrashBusy(null)
        const rows = result.results || []
        const succeeded = rows.filter((item) => item.ok).map((item) => item.sessionId)
        const failed = rows.filter((item) => !item.ok)
        if (succeeded.length) dsmMarkPurged(succeeded)
        dsmLoadTrashIds()
        loadTrash()
        if (failed.length) {
          const first = failed[0]
          setError(`清理完成 ${succeeded.length} 条，失败 ${failed.length} 条：${first.error || first.sessionId}`)
          const busyIds = failed.filter((f) => f.code === BUSY_CODE).map((f) => f.sessionId)
          setRetry(busyIds.length ? { run: () => purgeAllTrash(busyIds) } : null)
        } else {
          showToast('已清空回收站')
          setRetry(null)
        }
      })
      .catch((e) => {
        setTrashBusy(null)
        setError(String((e && e.message) || e))
        setRetry(e && e.code === BUSY_CODE ? { run: () => purgeAllTrash(all) } : null)
      })
  }

  const doMove = (it) => {
    if (!canMove.available) { setError(canMove.reason || '当前环境不支持跨工作区移动'); return }
    const targetPath = moveMode === 'new' ? newPath.trim() : null
    const targetWorkspaceId = moveMode === 'new' ? null : targetWs
    if (!targetPath && !targetWorkspaceId) { setError('请选择已有工作区或输入新的目标目录路径'); return }
    setBusy(it.sessionId)
    setError(null)
    postActiveAware('/archived-sessions/move', { sessionId: it.sessionId, targetPath, targetWorkspaceId })
      .then((r) => {
        setBusy(null)
        setOpenMove(null)
        setMoveMode('existing')
        setNewPath('')
        // 会话被 DSH 占用（活跃会话 / 未关闭的会话）：服务端已登记排队，等它
        // 释放（session/disposed）或下次启动时自动完成。不要谎报"已移动"。
        if (r && r.queued) {
          showToast(r.notes && r.notes.length ? r.notes.join(' ') : '该会话仍被 DSH 占用，已排队待移动。', 'err')
          setRetry(null)
          refresh()
          return
        }
        showToast(`已把「${it.title || it.sessionId}」移到 ${r.workspaceTitle || targetPath || '目标工作区'}`)
        // 非致命提示（如源目录仍有旧代日志未自动清理）：错误样式 + 停留更久，
        // 让用户来得及读完再去决定怎么处理。
        if (Array.isArray(r.notes) && r.notes.length > 0) showToast(r.notes.join(' '), 'err')
        // 移动只改 workspacePath/workspaceTitle：本地替换该行，不整表 refresh。
        setSessions((s) => s && s.map((x) => (x.sessionId === it.sessionId
          ? { ...x, workspacePath: r.workspacePath || targetPath || x.workspacePath, workspaceTitle: r.workspaceTitle || targetPath || x.workspaceTitle }
          : x)))
        setRetry(null)
      })
      .catch((e) => {
        setBusy(null)
        setError(String((e && e.message) || e))
        // 会话被 DSH 占用写权限：切走会话后原地重试即可，不必重新选目标。
        setRetry(e && e.code === BUSY_CODE ? { run: () => doMove(it) } : null)
      })
  }

  const doBatch = (action) => {
    if (!selIds.length || busy) return
    if (action === 'delete-many') {
      if (!confirmBatch) { setConfirmBatch(true); return }
      setConfirmBatch(false)
    }
    setBusy('__batch__')
    postJSON('/archived-sessions/' + action, { sessionIds: selIds })
      .then((r) => {
        setBusy(null)
        const n = (r && (r.archived || r.restored || r.deleted)) || selIds.length
        // 批量删默认也级联绑定子会话：如实说明连带回收了多少，避免「数量对不上」。
        const cascaded = Number((r && r.cascaded) || 0)
        const cascadedIds = ((r && r.results) || []).flatMap((x) => (x && x.cascadedIds) || [])
        showToast(`已处理 ${n} 个会话${cascaded ? `（连同 ${cascaded} 个${cascadeNoun(lineage, cascadedIds)}会话）` : ''}`)
        refresh()
      })
      .catch((e) => { setBusy(null); setConfirmBatch(false); setError(String((e && e.message) || e)) })
  }

  // issue #7：批量移动到同一个目标工作区。失败逐条回报，不中断其余会话。
  // 传入 ids 时只搬这些（用于「重试失败的会话」），否则搬当前选中。
  const doBatchMove = (retryIds) => {
    const ids = (Array.isArray(retryIds) && retryIds.length) ? retryIds : selIds
    if (!ids.length || busy) return
    if (!canMove.available) { setError(canMove.reason || '当前环境不支持跨工作区移动'); return }
    const targetPath = moveMode === 'new' ? newPath.trim() : null
    const targetWorkspaceId = moveMode === 'new' ? null : targetWs
    if (!targetPath && !targetWorkspaceId) { setError('请选择已有工作区或输入新的目标目录路径'); return }
    setBusy('__batch__')
    setError(null)
    setRetry(null)
    postActiveAware('/archived-sessions/move-many', { sessionIds: ids, targetPath, targetWorkspaceId })
      .then((r) => {
        setBusy(null)
        setBatchMoveOpen(false)
        setMoveMode('existing')
        setNewPath('')
        const moved = (r && r.moved) || 0
        const failed = (r && Array.isArray(r.failed)) ? r.failed : []
        const queued = (r && Array.isArray(r.queued)) ? r.queued : []
        if (queued.length) {
          // 活跃/被占用的会话：服务端已排队，用户切走该会话后由心跳触发自动完成。
          showToast(`${queued.length} 个会话仍被 DSH 占用，已排队；释放后会自动完成。`, 'err')
        }
        if (failed.length) {
          // 短 ID 列表 + 首个失败原因：长 UUID 全列出来不可读，原因只给第一条
          // （通常同批失败同因），完整原因仍可在控制台网络面板查到。
          const firstReason = failed[0] && failed[0].error ? `，首个原因：${failed[0].error.split('\n')[0]}` : ''
          setError(`已移动 ${moved} 个会话，${failed.length} 个失败（${failed.map((f) => shortId(f.sessionId)).join('、')}）${firstReason}`)
          // 被 DSH 占用写权限的那几个：切走会话后重试仍有戏，只重投这几条。
          const busyIds = failed.filter((f) => f.code === BUSY_CODE).map((f) => f.sessionId)
          setRetry(busyIds.length ? { run: () => doBatchMove(busyIds) } : null)
        } else if (moved > 0) {
          showToast(`已把 ${moved} 个会话移到 ${targetWs ? wsPath(targetWs) : targetPath}`)
          setRetry(null)
        } else {
          setRetry(null)
        }
        clearSel()
        refresh()
      })
      .catch((e) => {
        setBusy(null)
        setError(String((e && e.message) || e))
        setRetry(e && e.code === BUSY_CODE ? { run: () => doBatchMove(ids) } : null)
      })
  }

  const openMoveFor = (it) => {
    if (!canMove.available) { setError(canMove.reason || '当前环境不支持跨工作区移动'); return }
    if (openMove === it.sessionId) { setOpenMove(null); return }
    setOpenTags(null)
    setTargetWs(workspaces.length ? (targetWs || workspaces[0].workspaceId) : '')
    setMoveMode('existing')
    setNewPath('')
    setOpenMove(it.sessionId)
  }

  const pickDirectory = async () => {
    if (!workspacesSvc || picking) return
    setPicking(true)
    try {
      const p = await workspacesSvc.pickDirectory()
      if (p) { setNewPath(p); setMoveMode('new') }
    } catch (e) {
      setError(String((e && e.message) || e))
    } finally {
      setPicking(false)
    }
  }

  const toggleDetails = (it) => {
    if (openDetails === it.sessionId) { setOpenDetails(null); return }
    if (details[it.sessionId]) {
      // v3.6.2 #11：详情是同生命周期内永不失效的快照，重开永远显示旧数。
      // 加 30s TTL：过期即后台重取（先展示旧数据不闪空，回来再替换）。
      setOpenDetails(it.sessionId)
      const at = detailsAt.current[it.sessionId] || 0
      if (Date.now() - at > 30000) {
        postJSON('/archived-sessions/details', { sessionId: it.sessionId })
          .then((d) => { detailsAt.current[it.sessionId] = Date.now(); setDetails((m) => ({ ...m, [it.sessionId]: d })) })
          .catch(() => {})
      }
      return
    }
    setDetailsLoading(it.sessionId)
    postJSON('/archived-sessions/details', { sessionId: it.sessionId })
      .then((d) => {
        detailsAt.current[it.sessionId] = Date.now()
        setDetails((m) => ({ ...m, [it.sessionId]: d }))
        setDetailsLoading(null)
        setOpenDetails(it.sessionId)
      })
      .catch((e) => { setDetailsLoading(null); setError(String((e && e.message) || e)) })
  }

  const workspaceTag = (it) => {
    if (it.hasWorkspace && it.workspaceGone) {
      return <span className="archv-wtag archv-wgone" title={(it.workspacePath || '') + '（原工作区已删除）'}>工作区已删 · {pathName(it.workspacePath) || '?'}</span>
    }
    const wName = it.workspaceTitle || pathName(it.workspacePath)
    if (wName) return <span className="archv-wtag" title={it.workspacePath || ''}>{wName}</span>
    return <span className="archv-wtag">未分组</span>
  }

  const openTagsFor = (it) => {
    if (!tagsReady) { showToast(tagsState === 'failed' ? '标签数据未能加载，暂时无法编辑标签；重新打开设置面板可重试' : '标签数据还在加载中，稍候再试', 'err'); return }
    if (openTags === it.sessionId) { setOpenTags(null); return }
    setOpenMove(null)
    setCardTagName('')
    setOpenTags(it.sessionId)
  }

  const runMenu = (id, it) => {
    setOpenMenu(null)
    if (id === 'restore') act('restore', it)
    else if (id === 'archive') act('archive', it)
    else if (id === 'delete') setDelTarget(it)
    else if (id === 'move') openMoveFor(it)
    else if (id === 'tags') openTagsFor(it)
    else if (id === 'details') toggleDetails(it)
  }

  const rowMenu = (it) => {
    const items = it.archived
      ? [
          ['restore', '恢复'],
          ['move', openMove === it.sessionId ? '收起移动' : '移动'],
          ['tags', '标签'],
          ['details', openDetails === it.sessionId ? '收起详情' : '详情'],
          ['delete', '删除'],
        ]
      : [['archive', '归档'], ['move', '移动'], ['tags', openTags === it.sessionId ? '收起标签' : '标签'], ['details', '详情'], ['delete', '删除']]
    return (
      <div ref={openMenu === it.sessionId ? menuRef : null} className="more-wrap">
        <button
          type="button"
          className="more-btn"
          aria-label="更多操作"
          aria-haspopup="true"
          aria-expanded={openMenu === it.sessionId}
          onClick={(e) => { e.stopPropagation(); setOpenMenu(openMenu === it.sessionId ? null : it.sessionId) }}
        >⋯</button>
        {openMenu === it.sessionId && (
          <div className="more-menu" role="menu">
            {items.map(([id, label]) => {
              const blocked = (id === 'move' && !canMove.available) || (id === 'tags' && !tagsReady)
              const blockedTitle = id === 'move' ? canMove.reason : id === 'tags' ? tagsBlockedTitle : undefined
              return (
              <button
                key={id}
                type="button"
                role="menuitem"
                className={'more-item' + (id === 'delete' ? ' more-item-danger' : '')}
                disabled={blocked}
                title={blocked ? blockedTitle : undefined}
                onClick={() => runMenu(id, it)}
              >{label}</button>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="archv" role="region" aria-label="会话管理">
      <style>{CSS}</style>
      <div className="archv-head">
        <h2 className="archv-title">会话管理</h2>
        {capabilities && capabilities.buildStamp
          ? <span
              className="archv-stamp"
              role="button"
              aria-label="复制完整版本号"
              title={capabilities.buildStamp + (capabilities.projectionReadFace && capabilities.projectionReadFace !== 'none' ? ` · 投影 ${capabilities.projectionReadFace}` : '')}
              onClick={copyBuildStamp}
            >v{String(capabilities.buildStamp).split('+')[0]}</span>
          : null}
        {sessions !== null && <span className="archv-count" title={groupByLineage ? '子代理与旁支会话折叠在父会话下，不计入此数' : undefined} aria-label={`${totalTopCount} 个会话`}>{totalTopCount}</span>}
        {sessions !== null && (
          <div ref={segRef} className='archv-seg' role='group' aria-label='管理工具'>
            <span ref={segThumbRef} className='archv-seg-thumb' aria-hidden='true' />
            <button
              ref={(el) => { segBtnRefs.current[0] = el }}
              type='button'
              className={'archv-seg-btn' + (storageOpen ? ' archv-seg-btn-on' : '')}
              aria-expanded={storageOpen}
              onClick={() => { const next = !storageOpen; setStorageOpen(next); if (next) { setOpenTagMgr(false); setRenamingTagId(null); setAaOpen(false); if ((!storage || storageDirty.current) && !storageBusy) loadStorage() } }}
            >存储占用</button>
            <button
              ref={(el) => { segBtnRefs.current[1] = el }}
              type='button'
              className={'archv-seg-btn' + (openTagMgr ? ' archv-seg-btn-on' : '')}
              aria-expanded={openTagMgr}
              disabled={!tagsReady && !openTagMgr}
              title={tagsReady ? '新建 / 重命名 / 合并 / 删除标签' : tagsBlockedTitle}
              onClick={() => { const next = !openTagMgr; setOpenTagMgr(next); setRenamingTagId(null); if (next) { setStorageOpen(false); setAaOpen(false) } }}
            >标签管理{tagsReady && tagDefs.length ? ` (${tagDefs.length})` : ''}</button>
            <button
              ref={(el) => { segBtnRefs.current[2] = el }}
              type='button'
              className={'archv-seg-btn' + (aaOpen ? ' archv-seg-btn-on' : '')}
              aria-expanded={aaOpen}
              title={aa.lastRunAt ? `上次检查 ${fmtDate(aa.lastRunAt)}，归档 ${aa.lastArchivedCount} 个` : '尚未检查'}
              onClick={() => { const next = !aaOpen; setAaOpen(next); if (next) { setStorageOpen(false); setOpenTagMgr(false); setRenamingTagId(null) } }}
            >
              {aa.settings.inactiveDays > 0 && <span className='archv-seg-dot' aria-hidden='true' />}
              自动归档{aa.settings.inactiveDays ? ` · ${aa.settings.inactiveDays}天` : ''}
            </button>
          </div>
        )}
      </div>
      {error && (
        <div className="archv-err" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="archv-errretry"
            title={retry ? '把刚才失败的操作原样再做一次（例如先切走被占用的会话后重试）' : '重新加载会话列表'}
            onClick={() => {
              const run = retry && retry.run
              setRetry(null)
              if (run) run(); else refresh()
            }}
          >重试</button>
        </div>
      )}
      {sessions === null ? (
        <div className="archv-skel" aria-label="加载中">
          {[0, 1, 2].map((i) => <div key={i} className="archv-skel-card" />)}
        </div>
      ) : (
        <>
          <div className={'sess-fwrap' + (moreOpen ? ' sess-fmore-open' : '') + (filter === 'starred' || filter === 'empty' || filter === 'trash' ? ' sess-fsec-on' : '')}>
            <div className="sess-filter" role="tablist" aria-label="会话筛选">
              <button type="button" role="tab" aria-selected={filter === 'all'} className={'sess-fbtn' + (filter === 'all' ? ' sess-fbtn-on' : '')} onClick={() => { setFilter('all'); clearSel(); setConfirmBatch(false) }}>全部 ({totalTopCount})</button>
              <button type="button" role="tab" aria-selected={filter === 'active'} className={'sess-fbtn' + (filter === 'active' ? ' sess-fbtn-on' : '')} onClick={() => { setFilter('active'); clearSel(); setConfirmBatch(false) }}>活动 ({activeList.length})</button>
              <button type="button" role="tab" aria-selected={filter === 'archived'} className={'sess-fbtn' + (filter === 'archived' ? ' sess-fbtn-on' : '')} onClick={() => { setFilter('archived'); clearSel(); setConfirmBatch(false) }}>已归档 ({archivedList.length})</button>
              <span className="sess-fmore" role="tablist" aria-label="更多会话筛选">
                <button type="button" role="tab" aria-selected={filter === 'starred'} className={'sess-fbtn' + (filter === 'starred' ? ' sess-fbtn-on' : '')} onClick={() => { setFilter('starred'); clearSel(); setConfirmBatch(false) }}>已收藏 ({starredList.length})</button>
                <button type="button" role="tab" aria-selected={filter === 'empty'} className={'sess-fbtn' + (filter === 'empty' ? ' sess-fbtn-on' : '')} onClick={() => { setFilter('empty'); clearSel(); setConfirmBatch(false) }}>空白 ({emptyList.length})</button>
                <button type="button" role="tab" aria-selected={filter === 'trash'} className={'sess-fbtn' + (filter === 'trash' ? ' sess-fbtn-on' : '')} onClick={() => { setFilter('trash'); clearSel(); setConfirmBatch(false) }}>回收站 ({trash.length})</button>
              </span>
              <button type="button" className="sess-farrow" aria-expanded={moreOpen} aria-label={moreOpen ? '收起更多筛选' : '展开更多筛选'} title={moreOpen ? '收起更多筛选' : '展开更多筛选（已收藏 / 空白 / 回收站）'} onClick={() => setMoreOpen(!moreOpen)}>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </button>
            </div>
          </div>



          {/* T4 标签管理 sheet：照自动归档/待移动队列的 mv-sheet 先例。
              每行 = 名字 / 用量 / 重命名（内联输入）/ 并入 select + 确认 / 删除。
              删除确认文案含「只删标签，不会删除会话」红线（logic.tagDeleteConfirm）。 */}
          {openTagMgr && (
            <div className="mv-sheet" aria-label="标签管理">
              <div className="mv-sheet-head">
                <h3 className="mv-sheet-title">标签管理 · {tagDefs.length}</h3>
                <button type="button" className="mv-sheet-close" aria-label="关闭" onClick={() => { setOpenTagMgr(false); setRenamingTagId(null) }}>×</button>
              </div>
              <div className="mv-field">
                <label className="mv-field-label" htmlFor="dsm-tag-new">新建标签</label>
                <div className="mv-browse-row">
                  <input
                    id="dsm-tag-new"
                    type="text"
                    value={mgrTagName}
                    disabled={mgrBusy}
                    maxLength={24}
                    placeholder="标签名（不能含斜杠，最长 24 字）"
                    onChange={(e) => setMgrTagName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); createTag() } }}
                  />
                  <button type="button" className="archv-btn" disabled={mgrBusy || !mgrTagName.trim()} onClick={createTag}>新建</button>
                </div>
              </div>
              {tagDefs.length === 0 ? (
                <div className="dtl-note">还没有标签。在上方输入名字即可创建；给会话贴标签也可以在会话卡片的「⋯ → 标签」里进行。</div>
              ) : (
                <div>
                  {tagDefs.map((t) => {
                    const others = tagDefs.filter((o) => String(o.id) !== String(t.id))
                    return (
                      <div key={String(t.id)} className="dsm-tagrow">
                        {renamingTagId === String(t.id) ? (
                          <>
                            <input
                              className="dsm-tag-input"
                              type="text"
                              value={renameTagValue}
                              disabled={mgrBusy}
                              maxLength={24}
                              aria-label={'重命名标签 ' + t.name}
                              autoFocus
                              onChange={(e) => setRenameTagValue(e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitTagRename(t) } if (e.key === 'Escape') setRenamingTagId(null) }}
                            />
                            <span className="dsm-tag-acts">
                              <button type="button" className="archv-btn archv-go" disabled={mgrBusy || !renameTagValue.trim()} onClick={() => commitTagRename(t)}>保存</button>
                              <button type="button" className="archv-btn" disabled={mgrBusy} onClick={() => setRenamingTagId(null)}>取消</button>
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="dsm-tag-name" title={t.name}>{t.name}</span>
                            <span className="maint-note">{tagUsage[String(t.id)] || 0} 个会话</span>
                            <span className="dsm-tag-acts">
                              <button type="button" className="archv-btn" disabled={mgrBusy || renamingTagId !== null} title="重命名这个标签" onClick={() => { setRenamingTagId(String(t.id)); setRenameTagValue(t.name) }}>重命名</button>
                              {others.length > 0 && (
                                <>
                                  <select
                                    aria-label={'把标签「' + t.name + '」并入'}
                                    value={mergeTarget[String(t.id)] || ''}
                                    disabled={mgrBusy}
                                    title="把这个标签的所有会话并入另一个标签（并入后本标签删除）"
                                    onChange={(e) => setMergeTarget((m) => Object.assign({}, m, { [String(t.id)]: e.target.value }))}
                                  >
                                    <option value="">并入…</option>
                                    {others.map((o) => <option key={String(o.id)} value={String(o.id)}>{o.name}</option>)}
                                  </select>
                                  <button type="button" className="archv-btn" disabled={mgrBusy || !mergeTarget[String(t.id)]} title={mergeTarget[String(t.id)] ? '确认并入所选标签' : '先在左侧选择并入的目标标签'} onClick={() => mergeTag(t)}>确认</button>
                                </>
                              )}
                              <button type="button" className="archv-btn archv-del" disabled={mgrBusy} title="删除标签（只删标签，不会删除会话）" onClick={() => deleteTag(t)}>删除</button>
                            </span>
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
              <div className="dtl-note">标签是会话的自定义标记：新建、重命名、合并、删除都只改标记本身，不会删除或移动任何会话。单个会话的标签数量与标签总数都有服务端上限，超限时会提示并自动回退本地改动。</div>
            </div>
          )}
          {pendingQueue.length > 0 && (
            <div className="mv-sheet" aria-label="待移动队列">
              <div className="mv-sheet-head">
                <h3 className="mv-sheet-title">待移动队列 · {pendingQueue.length}</h3>
              </div>
              <div className="dtl-note">这些会话仍被 DSH 占用。切走或关掉它们、或重启 DSH 释放写句柄后，插件会自动完成移动。</div>
              {pendingQueue.map((q) => (
                <div key={String(q.sessionId)} className="dsm-kid-row">
                  <span className="dsm-kid-name" title={`${q.sessionId} → ${q.targetPath || ''}`}>{shortId(q.sessionId)}… → {pathTail(q.targetPath) || '目标工作区'}</span>
                  <span className="dsm-kid-acts">
                    {Number.isSafeInteger(q.attempts) && q.attempts > 0 ? <span className="maint-note">已失败 {q.attempts} 次</span> : null}
                    <button type="button" className="archv-btn" onClick={() => cancelQueuedMove(q.sessionId)}>取消</button>
                  </span>
                </div>
              ))}
            </div>
          )}
          {aaOpen && (
            <div className="mv-sheet" aria-label="自动归档设置">
              <div className="mv-sheet-head">
                <h3 className="mv-sheet-title">自动归档</h3>
                <button type="button" className="mv-sheet-close" aria-label="关闭" onClick={() => setAaOpen(false)}>×</button>
              </div>
              <div className="mv-field">
                <label className="mv-field-label" htmlFor="dsm-aa-days">将多久未活跃的会话自动归档</label>
                <select id="dsm-aa-days" value={aa.settings.inactiveDays} disabled={aaBusy} onChange={(e) => updateAutoArchive({ inactiveDays: Number(e.target.value) })}>
                  <option value="0">不自动归档</option>
                  <option value="30">30 天未活跃</option>
                  <option value="60">60 天未活跃</option>
                  <option value="90">90 天未活跃</option>
                </select>
              </div>
              <label className="aa-check">
                <input type="checkbox" checked={aa.settings.skipStarred !== false} disabled={aaBusy} onChange={(e) => updateAutoArchive({ skipStarred: e.target.checked })} />
                跳过已收藏的会话
              </label>
              <div className="mv-foot">
                {aa.lastRunAt ? <span className="maint-note" style={{ marginRight: 'auto' }}>上次检查 {fmtDate(aa.lastRunAt)}，归档 {aa.lastArchivedCount} 个</span> : <span className="maint-note" style={{ marginRight: 'auto' }}>尚未检查</span>}
                <button type="button" className="archv-btn" disabled={aaBusy || !aa.settings.inactiveDays} onClick={runAutoArchive}>{aaBusy ? '检查中…' : '立即检查'}</button>
              </div>
              <div className="dtl-note">
                自动归档只是把会话收进「已归档」，不删除任何数据，随时可恢复。当前正在使用的会话永远不会被自动归档。检查在打开本面板时触发，每天最多一次。
              </div>
            </div>
          )}
          {storageOpen && (
            <div className="mv-sheet" aria-label="存储占用">
              <div className="mv-sheet-head">
                <h3 className="mv-sheet-title">存储占用</h3>
                <div className="mv-sheet-actions">
                  <button type="button" className="archv-btn" disabled={storageBusy} onClick={loadStorage}>{storageBusy ? '统计中…' : '重新统计'}</button>
                  <button type="button" className="mv-sheet-close" aria-label="关闭" onClick={() => setStorageOpen(false)}>×</button>
                </div>
              </div>
              {storageError ? (
                <div className="archv-err" role="alert">
                  <span>{storageError}</span>
                  <button type="button" className="archv-errretry" onClick={loadStorage}>重试</button>
                </div>
              ) : !storage ? (
                <div className="archv-empty">统计中…</div>
              ) : storage.sessionCount === 0 ? (
                <div className="archv-empty">暂无会话，没有可统计的存储占用。</div>
              ) : (
                <>
                  <div className="dsm-storage-sum">
                    共 {fmtBytes(storage.totalBytes) || '0 B'} · {storage.sessionCount} 个会话{storage.unknownSessions ? ` · ${storage.unknownSessions} 个大小未知` : ''}
                  </div>
                  <div className="dsm-storage-list">
                    {storage.workspaces.map((w) => (
                      <div className="dsm-storage-row" key={w.key}>
                        <span className="dsm-storage-name" title={w.path || '未分组'}>{w.title || (w.path ? pathName(w.path) : '未分组')}</span>
                        <span className="dsm-storage-bar" aria-hidden="true"><span className="dsm-storage-fill" style={{ width: `${Math.round((w.share || 0) * 100)}%` }} /></span>
                        <span className="dsm-storage-size">{fmtBytes(w.bytes) || '—'}</span>
                        <span className="dsm-storage-count">{w.sessions} 个</span>
                      </div>
                    ))}
                  </div>
                  {storage.top.length > 0 && (
                    <div className="dtl-sec">
                      <div className="dtl-sec-t">占用最大的会话</div>
                      <div className="dsm-storage-list">
                        {storage.top.map((s) => (
                          <div className="dsm-storage-row" key={s.sessionId}>
                            <span className="dsm-storage-name" title={s.sessionId}>{s.title || s.sessionId}</span>
                            <span className="dsm-storage-size">{fmtBytes(s.sizeBytes) || '—'}</span>
                            <span className="dsm-storage-count">{s.workspaceTitle || (s.workspacePath ? pathName(s.workspacePath) : '未分组')}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="dtl-note">统计的是会话日志文件的磁盘占用（压缩后的实际大小），只读，不修改任何数据。</div>
                </>
              )}
            </div>
          )}
          {showSessionList && (
            <>
              <div className="sess-tools sess-tools-5" aria-label="查找和整理会话">
                <div className="sess-field">
                  <label className="archv-sr" htmlFor="dsm-search">搜索会话</label>
                  <input id="dsm-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery('') } }} placeholder="搜索标题、会话 ID 或工作区" />
                </div>
                <div className="sess-field">
                  <label className="archv-sr" htmlFor="dsm-workspace-filter">工作区</label>
                  <select id="dsm-workspace-filter" value={workspaceFilter} onChange={(e) => setWorkspaceFilter(e.target.value)}>
                    <option value="all">工作区：全部</option>
                    {/* issue #29：两项「非路径」口径。顺序按面板 chip 的语义排：
                        完全没有路径 = 未分组；有路径但已不在注册表 = 工作区已删。 */}
                    <option value={WS_UNGROUPED}>未分组</option>
                    <option value={WS_GONE}>工作区已删</option>
                    {workspaces.map((w) => <option key={w.workspaceId} value={w.workspaceId}>{w.title}{w.path ? ' · ' + w.path : ''}</option>)}
                    {/* 已存筛选可能指向已删除的工作区：补一个兜底 option，select 永不显示空白。
                        两个哨兵不是路径，不能走这条兜底（否则会渲染成「已删工作区 · ?」）。 */}
                    {workspaceFilter !== 'all' && workspaceFilter !== WS_UNGROUPED && workspaceFilter !== WS_GONE && !workspaces.some((w) => w.workspaceId === workspaceFilter) && (
                      <option value={workspaceFilter}>已删工作区 · {pathName(workspaceFilter) || '?'}</option>
                    )}
                  </select>
                </div>
                <div className="sess-field">
                  {/* T4 标签筛选（单选）。v1 明确不做多选 AND：见 logic.applyTagFilter 注释。 */}
                  <label className="archv-sr" htmlFor="dsm-tag-filter">标签</label>
                  <select
                    id="dsm-tag-filter"
                    value={tagFilter}
                    disabled={!tagsReady}
                    title={!tagsReady ? tagsBlockedTitle : tagFilter ? '当前按「' + (tagMap.get(tagFilter) || '所选标签') + '」筛选；多选组合可用「保存当前筛选」固化' : '按标签筛选（单选）'}
                    onChange={(e) => setTagFilter(e.target.value)}
                  >
                    <option value="">标签：全部</option>
                    {tagDefs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    {tagFilter && !tagMap.has(tagFilter) && <option value={tagFilter}>（已删标签）</option>}
                  </select>
                </div>
                <div className="sess-field">
                  <label className="archv-sr" htmlFor="dsm-sort">排序</label>
                  <select id="dsm-sort" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                    <option value="newest">排序：最新</option><option value="oldest">排序：最早</option><option value="title">排序：A–Z</option>
                  </select>
                </div>
                <div className="sess-field">
                  <label className="archv-sr" htmlFor="dsm-group">分组</label>
                  <select id="dsm-group" value={groupByLineage ? 'lineage' : 'flat'} onChange={(e) => setGroupByLineage(e.target.value === 'lineage')} title="血缘分组：子代理/旁支折叠、分支聚拢成组；平铺：与 DSH 原生一致，全部并列">
                    <option value="lineage">分组：血缘</option>
                    <option value="flat">分组：平铺</option>
                  </select>
                </div>
              </div>
              <div className="sess-results">
                {/* 一句话说清现状：有子代理折叠时，折叠数取代「共 X 个」尾巴
                    出现在同一句里；没有折叠时维持「显示 N 个，共 M 个」。
                    role=status 移到这句正文上，右侧保存控件组不进播报区。 */}
                <span className="sess-results-main" role="status">
                  显示 {topList.length - syntheticCount} 个会话
                  {foldedCount || branchFolded
                    ? `，另有 ${[foldedCount ? `${foldedCount} 个${foldedNoun}折叠在父会话下` : '', branchFolded ? `${branchFolded} 个分支聚成 ${branchGroupCount} 组` : ''].filter(Boolean).join('、')}`
                    : query || workspaceFilter !== 'all' || tagFilter
                      ? `，共 ${filter === 'archived' ? archivedList.length : filter === 'active' ? activeList.length : filter === 'starred' ? starredList.length : filter === 'empty' ? emptyList.length : totalTopCount} 个`
                      : (topList.length !== list.length ? `，共 ${list.length} 个` : '')}
                  {hasActiveFilters && (
                    <button type="button" className="archv-link-btn" onClick={resetFilters}>重置筛选</button>
                  )}
                  {selectableIds.length > 0 && selIds.length === 0 && (
                    <button type="button" className="archv-link-btn" title={groupByLineage ? '选中当前列表的会话行（折叠中的子代理/旁支与分支成员不会被选中）' : undefined} onClick={selectAll}>全选</button>
                  )}
                </span>
                {/* T4：计数行右侧的保存筛选控件组。保存 = 抓 {view,workspace,
                    sort,tag} 快照（logic.filterSnapshotOf）落盘；已存下拉
                    「选中即应用」（logic.filterShapeFromSaved 还原，非法字段
                    回落默认并 toast 标注），行内删除作用于当前选中项。 */}
                <span className="dsm-fbar">
                  {saveFilterOpen ? (
                    <>
                      <input
                        type="text"
                        value={saveFilterName}
                        maxLength={40}
                        placeholder="筛选名称"
                        aria-label="为当前筛选命名"
                        autoFocus
                        disabled={mgrBusy}
                        onChange={(e) => setSaveFilterName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveCurrentFilter() } if (e.key === 'Escape') { setSaveFilterOpen(false); setSaveFilterName('') } }}
                      />
                      <button type="button" className="archv-btn archv-go" disabled={mgrBusy || !saveFilterName.trim()} onClick={saveCurrentFilter}>保存</button>
                      <button type="button" className="archv-btn" disabled={mgrBusy} onClick={() => { setSaveFilterOpen(false); setSaveFilterName('') }}>取消</button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="archv-btn"
                      title="把当前视图 / 工作区 / 标签 / 排序存为一个可复用的筛选"
                      onClick={() => { setSaveFilterOpen(true); setSaveFilterName('') }}
                    >保存当前筛选</button>
                  )}
                  <select
                    aria-label="已存筛选"
                    value={savedFilters.some((f) => String(f.id) === appliedSavedId) ? appliedSavedId : ''}
                    disabled={!savedFilters.length || mgrBusy}
                    title={!savedFilters.length ? '还没有已存筛选；点左侧「保存当前筛选」创建' : '选择一个已存筛选并立即应用；选中后右侧可删除'}
                    onChange={(e) => applySavedFilter(e.target.value)}
                  >
                    <option value="">{savedFilters.length ? '已存筛选…' : '无已存筛选'}</option>
                    {savedFilters.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                  {appliedSavedId && (
                    <button
                      type="button"
                      className="archv-btn archv-del"
                      disabled={mgrBusy}
                      title={'删除已存筛选「' + ((savedFilters.find((f) => String(f.id) === appliedSavedId) || {}).name || appliedSavedId) + '」（只删这条保存的筛选，不动会话）'}
                      onClick={() => deleteSavedFilter(appliedSavedId)}
                    >删除</button>
                  )}
                </span>
              </div>
            </>
          )}

          {showSessionList && selIds.length > 0 && (
            <div className="sess-batch sess-batch-pin">
              <span className="sess-btntext">已选 {selIds.length} 项</span>
              {/* issue #18 第 3 条：全选只覆盖当前列表里能单独勾选的行；折叠中的
                  子代理 / 分支成员与合成头不参与，避免「选中了看不见的东西」。 */}
              <button type="button" className="archv-btn" disabled={selectableIds.length === 0} title={groupByLineage ? '选中当前列表的会话行（折叠中的子代理/旁支与分支成员不会被选中）' : undefined} onClick={selectAll}>{allSelected ? '取消全选' : '全选'}</button>
              {selIds.length > 0 && (
                <>
                  {filter === 'archived' && (
                    <button type="button" className="archv-btn" disabled={busy !== null} onClick={() => doBatch('restore-many')}>恢复所选</button>
                  )}
                  {filter !== 'archived' && (
                    <button type="button" className="archv-btn" disabled={busy !== null} onClick={() => doBatch('archive-many')}>归档所选</button>
                  )}
                  {/* issue #18 复访：批量删除（移入回收站）原先只挂在「已归档」
                      视图下，全部 / 活动 / 已收藏 / 空白视图多选后没有任何删除
                      入口，与单条会话的「… → 移到回收站」不一致。各会话视图都给，
                      回收站视图本身不走这个列表（showSessionList 已排除）。 */}
                  <button type="button" className="archv-btn archv-del" disabled={busy !== null} title="移入回收站，可在回收站恢复" onClick={() => doBatch('delete-many')}>{confirmBatch ? '确认删除所选?' : '删除所选'}</button>
                  {canMove.available && (
                    <button
                      type="button"
                      className="archv-btn"
                      disabled={busy !== null}
                      aria-expanded={batchMoveOpen}
                      onClick={() => setBatchMoveOpen(!batchMoveOpen)}
                    >
                      移动所选…
                    </button>
                  )}
                  <button type="button" className="archv-btn" onClick={clearSel}>取消选择</button>
                </>
              )}
              {selIds.length > 0 && batchMoveOpen && canMove.available && (
                <div className="mv-sheet" role="region" aria-label="批量移动到工作区">
                  <div className="mv-sheet-head">
                    <h3 className="mv-sheet-title">批量移动 {selIds.length} 个会话</h3>
                    <button type="button" className="mv-sheet-close" aria-label="关闭" onClick={() => setBatchMoveOpen(false)}>×</button>
                  </div>
                  <div className="mv-seg" role="tablist">
                    <button type="button" role="tab" aria-selected={moveMode === 'existing'} className={'mv-segbtn' + (moveMode === 'existing' ? ' mv-segbtn-on' : '')} onClick={() => setMoveMode('existing')}>已有工作区</button>
                    <button type="button" role="tab" aria-selected={moveMode === 'new'} className={'mv-segbtn' + (moveMode === 'new' ? ' mv-segbtn-on' : '')} onClick={() => setMoveMode('new')}>新建目录</button>
                  </div>
                  {moveMode === 'existing' ? (
                    <div className="mv-field">
                      <label className="mv-field-label" htmlFor="mv-batch-ws">目标工作区</label>
                      <select id="mv-batch-ws" value={targetWs} onChange={(e) => setTargetWs(e.target.value)}>
                        {workspaces.length === 0 && <option value="">（暂无工作区）</option>}
                        {workspaces.map((w) => (
                          <option key={w.workspaceId} value={w.workspaceId}>{w.title} · {w.path}</option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="mv-field">
                      <label className="mv-field-label" htmlFor="mv-batch-path">新工作区目录路径</label>
                      <div className="mv-browse-row">
                        <input
                          id="mv-batch-path"
                          type="text"
                          value={newPath}
                          onChange={(e) => setNewPath(e.target.value)}
                          placeholder="例如 /Users/you/Projects/demo 或 ~/demo"
                        />
                        <button
                          type="button"
                          className="archv-btn"
                          onClick={pickDirectory}
                          disabled={busy !== null || picking || !workspacesSvc}
                          title={!workspacesSvc ? '当前运行环境不支持系统目录选择' : '打开系统目录选择窗口'}
                        >
                          {picking ? '选择中…' : '浏览…'}
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="mv-foot">
                    <button type="button" className="archv-btn" onClick={() => setBatchMoveOpen(false)}>取消</button>
                    <button type="button" className="archv-btn archv-go" disabled={busy !== null} onClick={() => doBatchMove()}>
                      {busy === '__batch__' && <span className="archv-spin" aria-hidden="true" />}确认移动
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {showSessionList && topList.length === 0 && orphanSubagents.length === 0 ? (
            <div className="archv-empty">{hasActiveFilters ? <><span>没有匹配的会话。请调整搜索词、标签或工作区筛选。</span><button type="button" className="archv-link-btn" onClick={resetFilters}>重置筛选</button></> : filter === 'archived' ? '目前没有归档会话。在“全部”里选中会话点“归档”即可收纳进来。' : filter === 'active' ? '目前没有活动会话。' : filter === 'starred' ? '还没有收藏的会话。点击会话左侧的星标即可收藏。' : filter === 'empty' ? '没有空白会话。新开会话还没产生内容时会归到这里，侧栏会自动隐藏它们。' : '暂无可管理的会话。'}</div>
          ) : showSessionList ? (
            <div className="archv-list" role="list">
              {visibleTopList.map((it) => {
                if (it && it.syntheticRoot) {
                  // 缺失父的分支组头（合成行）：无勾选/星标/菜单/打开，不可导航——
                  // 它代表的来源会话不在当前列表（被筛掉/已归档/已删除），只作归属展示。
                  const root = String(it.syntheticRoot)
                  const members = branchGroupsOf.get(root) || []
                  const open = !!openBranches[root] || branchHit(root)
                  const srcTitle = dsmAuthoritativeTitles.get(root)
                  return (
                    // issue #18 第 2 条：合成头先前在这里提前 return，只渲染按钮与
                    // 「来源：」，展开时什么都不会出现（成员列表只挂在普通卡片的
                    // renderBranchGroup 上）。这里补上同一个成员渲染器——按钮、
                    // 展开状态、搜索命中展开都复用分支组的既有语义。
                    <React.Fragment key={it.sessionId}>
                      <div className="dsm-src-head" role="listitem">
                        <button
                          type="button"
                          className="dsm-kids-toggle"
                          aria-expanded={open}
                          title={(open ? '收起 ' : '展开 ') + members.length + ' 个分支会话（来源会话不在当前列表）'}
                          onClick={() => toggleBranch(root)}
                        >
                          {open ? '▾' : '▸'} {members.length} 分支
                        </button>
                        <span className="dsm-src-name" title={root}>{'来源：' + (srcTitle || shortId(root))}</span>
                      </div>
                      {renderBranchGroup(root)}
                    </React.Fragment>
                  )
                }
                const date = fmtDate(it.createdAt)
                const expanded = openMove === it.sessionId || openTags === it.sessionId
                return (
                  <div key={it.sessionId} className={'archv-card' + (selected[it.sessionId] ? ' archv-card-sel' : '') + (expanded ? ' archv-card-exp' : '')} role="listitem">
                    <div className="archv-row">
                      <input
                        type="checkbox"
                        className="archv-check"
                        checked={!!selected[it.sessionId]}
                        onClick={(e) => { lastShiftRef.current = e.shiftKey }}
                        onChange={() => { const shift = lastShiftRef.current; lastShiftRef.current = false; toggle(it.sessionId, shift) }}
                        aria-label={'选择 ' + (it.title || it.sessionId)}
                      />
                      <button
                        type="button"
                        className={'archv-star' + (it.starred ? ' archv-star-on' : '')}
                        aria-pressed={!!it.starred}
                        aria-label={(it.starred ? '取消收藏 ' : '收藏 ') + (it.title || it.sessionId)}
                        title={it.starred ? '取消收藏' : '收藏'}
                        onClick={(e) => { e.stopPropagation(); toggleStar(it) }}
                      >
                        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M12 2.5l2.9 5.9 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5L2.5 9.3l6.6-.9z" /></svg>
                      </button>
                      <div className="archv-body">
                        <div className="archv-main">
                          <div className="archv-titlerow">
                            <span className="archv-name" title={it.title || ''}>{it.title || '(无标题)'}</span>
                            {branchBadge(it.sessionId)}
                            {emptyBadge(it.sessionId)}
                            {tagChips(it.sessionId)}
                            {kidsBadge(it.sessionId)}
                            {branchGroupBadge(it.sessionId)}
                            <button type="button" className={'archv-id' + (copiedId === it.sessionId ? ' archv-id-copied' : '')} title={it.sessionId + '（点击复制完整 ID）'} aria-label={'复制会话 ID ' + it.sessionId} onClick={(e) => { e.stopPropagation(); copySessionId(it.sessionId) }}>{copiedId === it.sessionId ? '已复制' : shortId(it.sessionId)}</button>
                          </div>
                          <div className="archv-meta">
                            {it.archived ? <span className="archv-wtag archv-wgone">已归档</span> : <span className="archv-wtag archv-active">活动</span>}
                            {workspaceTag(it)}
                            {date && <><span className="archv-dot">·</span><span className="archv-date">{date}</span></>}
                          </div>
                        </div>
                        {rowMenu(it)}
                      </div>
                    </div>
                    {groupByLineage && renderKids(it.sessionId, 0)}
                    {groupByLineage && renderBranchGroup(it.sessionId)}
                    {expanded && (
                      <div className="mv-sheet" role="region" aria-label="移动到工作区">
                        <div className="mv-sheet-head">
                          <h3 className="mv-sheet-title">移动到工作区</h3>
                          <button type="button" className="mv-sheet-close" aria-label="关闭" onClick={() => setOpenMove(null)}>×</button>
                        </div>
                        <div className="mv-seg" role="tablist">
                          <button type="button" role="tab" aria-selected={moveMode === 'existing'} className={'mv-segbtn' + (moveMode === 'existing' ? ' mv-segbtn-on' : '')} onClick={() => setMoveMode('existing')}>已有工作区</button>
                          <button type="button" role="tab" aria-selected={moveMode === 'new'} className={'mv-segbtn' + (moveMode === 'new' ? ' mv-segbtn-on' : '')} onClick={() => setMoveMode('new')}>新建目录</button>
                        </div>
                        {moveMode === 'existing' ? (
                          <div className="mv-field">
                            <label className="mv-field-label" htmlFor="mv-target-ws">目标工作区</label>
                            <select id="mv-target-ws" value={targetWs} onChange={(e) => setTargetWs(e.target.value)}>
                              {workspaces.length === 0 && <option value="">（暂无工作区）</option>}
                              {workspaces.map((w) => (
                                <option key={w.workspaceId} value={w.workspaceId}>{w.title} · {w.path}</option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <div className="mv-field">
                            <label className="mv-field-label" htmlFor="mv-new-path">新工作区目录路径</label>
                            <div className="mv-browse-row">
                              <input
                                id="mv-new-path"
                                type="text"
                                value={newPath}
                                onChange={(e) => setNewPath(e.target.value)}
                                placeholder="例如 /Users/you/Projects/demo 或 ~/demo"
                              />
                              <button
                                type="button"
                                className="archv-btn"
                                onClick={pickDirectory}
                                disabled={busy !== null || picking || !workspacesSvc}
                                title={!workspacesSvc ? '当前运行环境不支持系统目录选择' : '打开系统目录选择窗口'}
                              >
                                {picking ? '选择中…' : '浏览…'}
                              </button>
                            </div>
                          </div>
                        )}
                        <div className="mv-foot">
                          <button type="button" className="archv-btn" onClick={() => setOpenMove(null)}>取消</button>
                          <button type="button" className="archv-btn archv-go" disabled={busy !== null} onClick={() => doMove(it)}>
                            {busy === it.sessionId && <span className="archv-spin" aria-hidden="true" />}确认移动
                          </button>
                        </div>
                      </div>
                    )}
                    {openTags === it.sessionId && (() => {
                      // T4 卡内标签编辑 sheet（mv-sheet 同型）：勾选即时全量
                      // /tags/set，乐观 + 回滚；死 id 行不渲染。底部「新建标签
                      // 并贴上」回车即提交。
                      const cur = Array.isArray(assignments[String(it.sessionId)]) ? assignments[String(it.sessionId)] : []
                      const locked = tagBusy !== null || !tagsReady
                      return (
                      <div className="mv-sheet" role="region" aria-label="会话标签">
                        <div className="mv-sheet-head">
                          <h3 className="mv-sheet-title">会话标签 · {it.title || shortId(it.sessionId)}</h3>
                          <button type="button" className="mv-sheet-close" aria-label="关闭" onClick={() => setOpenTags(null)}>×</button>
                        </div>
                        {tagDefs.length === 0 ? (
                          <div className="dtl-note">还没有标签，在下方新建第一个。</div>
                        ) : (
                          <div className="dsm-taglist">
                            {tagDefs.map((t) => {
                              const checked = cur.some((id) => String(id) === String(t.id))
                              return (
                                <label className="dsm-tagcheck" key={String(t.id)}>
                                  <input type="checkbox" checked={checked} disabled={locked} onChange={() => toggleTagFor(it.sessionId, t.id)} />
                                  <span className="dsm-tagcheck-name" title={t.name}>{t.name}</span>
                                </label>
                              )
                            })}
                          </div>
                        )}
                        <div className="mv-field">
                          <label className="mv-field-label" htmlFor={'dsm-tag-attach-' + String(it.sessionId)}>新建标签并贴上</label>
                          <div className="mv-browse-row">
                            <input
                              id={'dsm-tag-attach-' + String(it.sessionId)}
                              type="text"
                              value={cardTagName}
                              disabled={locked}
                              maxLength={24}
                              placeholder="标签名（不能含斜杠，最长 24 字）"
                              onChange={(e) => setCardTagName(e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); createTagAndAttach(it.sessionId) } }}
                            />
                            <button type="button" className="archv-btn" disabled={locked || !cardTagName.trim()} title={locked && !tagsReady ? '标签数据未能加载，暂时无法新建标签' : '新建这个标签并立即贴到当前会话'} onClick={() => createTagAndAttach(it.sessionId)}>贴上</button>
                          </div>
                        </div>
                        <div className="dtl-note">勾选即时生效；单个会话的标签数量以服务端上限为准，超时会提示并回退。</div>
                      </div>
                      )
                    })()}
                    {openDetails === it.sessionId && (
                      <div className="dtl-sheet" role="region" aria-label="会话详情">
                        <div className="dtl-sheet-head">
                          <h3 className="dtl-sheet-title">会话详情</h3>
                          <button type="button" className="mv-sheet-close" aria-label="关闭详情" onClick={() => setOpenDetails(null)}>×</button>
                        </div>
                        {detailsLoading === it.sessionId ? (
                          <div className="archv-skel" aria-label="加载中">{[0, 1].map((i) => <div key={i} className="archv-skel-card" />)}</div>
                        ) : (() => {
                          const d = details[it.sessionId]
                          if (!d) return <div className="dtl-paths">暂无详情</div>
                          const st = d.stats || {}
                          const tools = st.toolCounts ? Object.entries(st.toolCounts).sort((a, b) => b[1] - a[1]).slice(0, 10) : []
                          return (
                            <div>
                              <div className="dtl-grid">
                                <div className="dtl-cell"><span className="dtl-k">磁盘占用</span><span className="dtl-v">{fmtBytes(d.sizeBytes) || '—'}</span></div>
                                <div className="dtl-cell"><span className="dtl-k">轮次 / 步骤</span><span className="dtl-v">{st.turns ?? 0} / {st.steps ?? 0}</span></div>
                                <div className="dtl-cell"><span className="dtl-k">用户 / 助手</span><span className="dtl-v">{st.userMessages ?? 0} / {st.assistantMessages ?? 0}</span></div>
                                <div className="dtl-cell"><span className="dtl-k">工具调用</span><span className="dtl-v">{st.toolCalls ?? 0}</span></div>
                                <div className="dtl-cell"><span className="dtl-k">图片附件</span><span className="dtl-v">{st.attachments ?? 0}</span></div>
                                <div className="dtl-cell"><span className="dtl-k">创建 / 更新</span><span className="dtl-v">{fmtDate(d.createdAt) || '—'} · {fmtDate(d.updatedAt) || '—'}</span></div>
                              </div>
                              {tools.length > 0 && (
                                <div className="dtl-sec"><div className="dtl-sec-t">工具使用</div>
                                  <div className="dtl-tags">{tools.map(([t, c]) => <span className="dtl-tag" key={t}>{t} ×{c}</span>)}</div>
                                </div>
                              )}
                              {st.fetches && st.fetches.length > 0 && (
                                <div className="dtl-sec"><div className="dtl-sec-t">搜索 / 抓取</div>
                                  <ul className="dtl-list">{st.fetches.map((f, i) => <li key={i}>{f.tool}{f.query ? ` 「${f.query}」` : ''}</li>)}</ul>
                                </div>
                              )}
                              {d.files && d.files.length > 0 && (
                                <div className="dtl-sec"><div className="dtl-sec-t">写过的文件（{d.files.length}）</div>
                                  <ul className="dtl-list">{d.files.map((f, i) => <li key={i}><code>{f.path}</code> <span className="dtl-filetool">({f.tool})</span></li>)}</ul>
                                </div>
                              )}
                              {d.lineage && (d.lineage.parentSessionId || (d.lineage.children && d.lineage.children.length > 0) || (d.lineage.subagents && d.lineage.subagents.length > 0) || (d.lineage.sides && d.lineage.sides.length > 0)) && (
                                <div className="dtl-sec"><div className="dtl-sec-t">血缘</div>
                                  <div className="dtl-paths">
                                    {d.lineage.parentSessionId && <div>父会话: <code>{d.lineage.parentSessionId}</code>{d.lineage.origin === 'rewind' && <span className='maint-note'>（回退会话，按独立会话展示）</span>}</div>}
                                    {d.lineage.children && d.lineage.children.length > 0 && <div>分支会话 ({d.lineage.children.length}): <code>{d.lineage.children.join(', ')}</code></div>}
                                    {d.lineage.subagents && d.lineage.subagents.length > 0 && <div>子代理 ({d.lineage.subagents.length}): <code>{d.lineage.subagents.join(', ')}</code></div>}
                                    {d.lineage.sides && d.lineage.sides.length > 0 && <div>旁支 ({d.lineage.sides.length}): <code>{d.lineage.sides.join(', ')}</code></div>}
                                  </div>
                                </div>
                              )}
                              <div className="dtl-sec">
                                <div className="dtl-sec-t">导出</div>
                                <div className="dtl-export">
                                  <a
                                    className="archv-btn"
                                    href={`/api/session.export?sessionId=${encodeURIComponent(it.sessionId)}&includeDescendants=true`}
                                    onClick={(e) => e.stopPropagation()}
                                    style={zipOk ? undefined : { pointerEvents: 'none', opacity: 0.45 }}
                                    title={zipOk ? '含子会话与附件，由 DSH 提供' : '当前持久化后端不支持原始日志导出'}
                                  >下载原始日志 (ZIP)</a>
                                  <button type="button" className="archv-btn" disabled={mdBusy === it.sessionId} onClick={() => exportMarkdown(it)}>{mdBusy === it.sessionId ? '生成中…' : '导出 Markdown'}</button>
                                </div>
                                <div className="dtl-note">ZIP 含子会话与附件，由 DSH 提供 · Markdown 为本插件生成的可读对话记录</div>
                              </div>
                            </div>
                          )
                        })()}
                      </div>
                    )}
                  </div>
                )
              })}
              {/* issue #18 第 1 条：父会话不在当前列表（已删除 / 已归档 / 被筛选）
                  的子代理不再平铺成上百个「(无标题)」行，统一收进这一张卡片：
                  默认收起不占版面，展开后逐条可打开 / 归档 / 删除，一条都不丢。 */}
              {groupByLineage && orphanSubagents.length > 0 && (
                <div className="archv-card dsm-orphan-card" role="listitem">
                  <div className="archv-row">
                    <div className="archv-body">
                      <div className="archv-main">
                        <div className="archv-titlerow">
                          <button
                            type="button"
                            className="dsm-kids-toggle"
                            aria-expanded={orphanOpen}
                            title={(orphanOpen ? '收起 ' : '展开 ') + orphanSubagents.length + ' 个未归属的' + orphanNoun + '会话'}
                            onClick={() => setOpenOrphans(!openOrphans)}
                          >
                            {orphanOpen ? '▾' : '▸'} {orphanSubagents.length} {orphanNoun}
                          </button>
                          <span className="archv-name">未归属的{orphanNoun}会话</span>
                        </div>
                        <div className="archv-meta">
                          <span className="archv-wtag archv-wgone">父会话不在当前列表</span>
                          <span className="archv-dot">·</span>
                          <span className="archv-date">不再混进上面的会话列表；展开后可打开 / 归档 / 删除</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  {orphanOpen && (
                    <div className="dsm-kids" aria-label={'未归属' + orphanNoun + '会话'}>
                      {orphanSubagents.map((k) => {
                        const li = lineage[String(k.sessionId)]
                        const rowNoun = li && li.origin === 'side' ? '旁支' : '子代理'
                        return (
                          <div className="dsm-kid" key={k.sessionId}>
                            <div className="dsm-kid-row">
                              <span className="dsm-kid-name" title={k.title || k.sessionId}>{k.title || '(无标题)'}</span>
                              {emptyBadge(k.sessionId)}
                              {tagChips(k.sessionId)}
                              <span className="dsm-kid-meta">{k.archived ? '已归档' : '活动'}{fmtDate(k.createdAt) ? ` · ${fmtDate(k.createdAt)}` : ''}</span>
                              <span className="dsm-kid-acts">
                                <button type="button" className="archv-btn" disabled={busy !== null} title={'切换到这个' + rowNoun + '会话（设置面板挡着会话区，关掉即可看到）'} onClick={async () => {
                                  const name = k.title || (String(k.sessionId).slice(0, 8) + '…')
                                  const res = await dsmOpenSessionById(k.sessionId, (li && li.parentSession) || null, (li && li.origin) || '')
                                  const msg = openSubagentToast(res, name, 'panel', (li && li.origin) || '')
                                  showToast(msg.text, msg.kind)
                                }}>打开</button>
                                <button type="button" className="archv-btn" disabled={busy !== null} onClick={() => act(k.archived ? 'restore' : 'archive', k)}>{k.archived ? '恢复' : '归档'}</button>
                                <button type="button" className="archv-btn archv-del" disabled={busy !== null} title="移入回收站，可在回收站恢复" onClick={() => setDelTarget(k)}>删除</button>
                              </span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
              {hasMoreRows && (
                <div className="archv-more-row" ref={loadMoreRef}>
                  <button type="button" className="archv-btn" onClick={() => setRenderLimit((n) => n + PANEL_RENDER_STEP)}>
                    显示更多（还有 {remainingRowCount} 条）
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </>
      )}
      {toast && <div className={'archv-status' + (toast.kind === 'err' ? ' archv-status-err' : '') + (String(toast.msg).length > 28 ? ' archv-status-long' : '')} role="status" title="点击关闭" onClick={() => setToast(null)}>{toast.msg}</div>}
      {delTarget && (
        <div className="dlg-backdrop" onClick={() => setDelTarget(null)}>
          <div ref={dialogRef} className="dlg" role="alertdialog" aria-modal="true" aria-label="删除会话" onClick={(e) => e.stopPropagation()}>
            <h3 className="dlg-title">删除会话</h3>
            <p className="dlg-text">确认删除「{delTarget.title || delTarget.sessionId}」？将移入回收站，可在本页底部「回收站」中恢复或彻底删除。</p>
            {delCascadeCount > 0 && (
              <label className="dlg-check">
                <input type="checkbox" checked={cascadeSub} disabled={busy !== null} onChange={(e) => setCascadeSub(e.target.checked)} />
                <span>{delCascade.hasSide
                  ? `同时删除它的 ${delCascadeCount} 个子会话（子代理与旁支的生命周期跟随父会话）。取消勾选则保留，它们会收进「未归属的子会话」卡片，仍可单独处理。`
                  : `同时删除它的 ${delCascadeCount} 个子代理会话（子代理生命周期跟随父会话）。取消勾选则保留，它们会收进「未归属的子代理会话」卡片，仍可单独处理。`}</span>
              </label>
            )}
            <div className="dlg-actions">
              <button type="button" className="archv-btn" disabled={busy !== null} onClick={() => setDelTarget(null)}>取消</button>
              <button type="button" className="archv-btn archv-del" disabled={busy !== null} onClick={doDeleteConfirmed}>移入回收站</button>
            </div>
          </div>
        </div>
      )}
      {filter === 'trash' && <section className="dsm-trash" aria-label="回收站">
        <div className="dsm-trash-h">
          <h3>回收站</h3>
          <span className="dsm-trash-count">{trash.length ? `（${trash.length} 个待清理）` : '（空）'}</span>
        </div>
        <div className="sess-tools">
          <div className="sess-field">
            <label htmlFor="dsm-retention">自动清理</label>
            <select id="dsm-retention" value={trashSettings.retentionDays || 0} disabled={trashBusy !== null} onChange={(e) => updateRetention(e.target.value)}>
              <option value="0">不自动清理</option><option value="7">保留 7 天</option><option value="30">保留 30 天</option><option value="90">保留 90 天</option>
            </select>
          </div>
          <div className="sess-field"><label>数据检查</label><button type="button" className="archv-btn" disabled={trashBusy !== null} onClick={verifyTrash}>{trashBusy === '__verify' ? '校验中…' : '校验日志完整性'}</button></div>
          <div className="sess-field"><label>永久清理</label><button type="button" className="archv-btn archv-del" disabled={trashBusy !== null || !trash.length || !canPurge.available} aria-disabled={!canPurge.available} title={!canPurge.available ? canPurge.reason : '物理删除这些日志，释放磁盘空间'} onClick={() => setPurgeTarget('__all')}>清空回收站</button></div>
        </div>
        {!canPurge.available && (
          <div className="archv-empty" role="status">
            {canPurge.reason}。回收站条目会一直保留，可随时恢复；当前 DSH 版本下移入回收站<b>不会释放磁盘空间</b>，会话日志仍完整保留在原工作区目录。
          </div>
        )}
        <div className="dtl-note">回收站是软删除：日志仍留在原工作区目录，「彻底删除」才是真正释放磁盘空间的一步（当前版本未支持时会保持禁用）。</div>
        {trashCheck && <div className={trashCheck.missing ? 'archv-err' : 'archv-empty'} role="status">校验完成：{trashCheck.healthy} 条正常，{trashCheck.missing} 条日志缺失，{trashCheck.unverified || 0} 条无法直接核验。</div>}
        {trash.length === 0 ? (
          <div className="dsm-trash-empty">回收站为空。删除的会话会先进入这里，可恢复或彻底删除。</div>
        ) : (
          <div className="dsm-trash-list">
            {trash.map((t) => {
              // 只有校验明确说过 missing 的条目才给「仅移除记录」；没校验就不显示，
              // 免得把「日志其实还在」的条目按幽灵处理。
              const missing = !!(trashCheck && Array.isArray(trashCheck.results)
                && trashCheck.results.some((r) => String(r.sessionId) === String(t.sessionId) && r.status === 'missing'))
              return (
                <div key={t.sessionId} className="dsm-trash-row">
                  <span className="dsm-trash-name" title={t.sessionId}>
                    {t.title || t.sessionId}
                    {missing && <em className="dsm-trash-missing">日志缺失</em>}
                  </span>
                  <span className="dsm-trash-date">{fmtDate(t.deletedAt)}</span>
                  <span className="dsm-trash-actions">
                    <button type="button" className="archv-btn" disabled={trashBusy !== null || missing || !canRestoreTrash.available} title={missing ? '日志已不在磁盘上，无法恢复' : (!canRestoreTrash.available ? canRestoreTrash.reason : '恢复到删除前的位置与归档状态')} onClick={() => restoreTrash(t.sessionId)}>恢复</button>
                    {missing
                      ? <button type="button" className="archv-btn archv-del" disabled={trashBusy !== null} title="日志已不在磁盘上，只清理这条回收站记录（不删除任何文件）" onClick={() => setForgetTarget(t)}>仅移除记录</button>
                      : <button type="button" className="archv-btn archv-del" disabled={trashBusy !== null || !canPurge.available} title={!canPurge.available ? canPurge.reason : undefined} onClick={() => setPurgeTarget(t.sessionId)}>彻底删除</button>}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>}
      {purgeTarget && (
        <div className="dlg-backdrop" onClick={() => setPurgeTarget(null)}>
          <div ref={dialogRef} className="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dsm-purge-title" onClick={(e) => e.stopPropagation()}>
            <h3 id="dsm-purge-title" className="dlg-title">永久删除{purgeTarget === '__all' ? '全部回收站会话' : '这个会话'}？</h3>
            <p className="dlg-text">此操作会物理删除日志并释放磁盘空间，无法恢复。归档、筛选和重新安装插件都不能找回这些数据。</p>
            <div className="dlg-actions">
              <button type="button" className="archv-btn" onClick={() => setPurgeTarget(null)}>取消</button>
              <button type="button" className="archv-btn archv-del" onClick={() => { const target = purgeTarget; setPurgeTarget(null); target === '__all' ? purgeAllTrash() : purgeTrash(target) }}>确认永久删除</button>
            </div>
          </div>
        </div>
      )}
      {forgetTarget && (
        <div className="dlg-backdrop" onClick={() => setForgetTarget(null)}>
          <div ref={dialogRef} className="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dsm-forget-title" onClick={(e) => e.stopPropagation()}>
            <h3 id="dsm-forget-title" className="dlg-title">仅移除这条回收站记录？</h3>
            <p className="dlg-text">该会话的日志已不在磁盘上（可能被外部删除或移走），恢复不可能成功。这里只清理回收站里的这条记录，<b>不会删除任何文件</b>；如果日志其实还在别处，请先取消并在工作区目录里确认。</p>
            <div className="dlg-actions">
              <button type="button" className="archv-btn" disabled={trashBusy !== null} onClick={() => setForgetTarget(null)}>取消</button>
              <button type="button" className="archv-btn archv-del" disabled={trashBusy !== null} onClick={() => forgetTrash(forgetTarget.sessionId)}>仅移除记录</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ---- Main-page sidebar session "⋯" menu augmentation (DOM shim) -----------
// DSH core renders the sidebar session list (dsh-client-ui-workspace) with a
// per-row "⋯" Menu whose items (rename / fork / archive) are hardcoded — there
// is NO plugin slot for adding per-session menu items, and the row DOM carries
// no sessionId. To honor the request we augment the already-opened portalled
// menu via DOM: we watch for a [role="menu"] portalled to document.body whose
// React fiber chain reaches a SessionNodeItem (i.e. it is a session menu), read
// the session id (and current cwd) off that fiber, then clone an existing menu
// item to append "移动会话" / "删除会话". This is intentionally a DOM shim and is
// fragile against DSH UI updates (class names / fiber shape / menu markup).
/* 子代理行的名字按内容收缩、体积靠 margin-left:auto 右对齐：短标题不再被拉伸出
   空档，体积那一列的对齐也保住（数据列对齐比「填满」更重要）。
   只作用于侧栏子代理行 —— .dsm-sub-name 这个类名移动菜单也在用，那边仍要
   flex:1 把「当前」标记顶到右边缘，不能被这条规则带走。
   注：这段必须留在模板字符串外面。CSS 模板是反引号字符串，注释里只要出现一个
   反引号就会提前闭合它，后面整段 CSS 会变成 JS 表达式，factory 求值时报
   ReferenceError（v3.9.0 的事故，issue #33）。同理，模板内不要写 ${。 */
const SIDEBAR_AUG_CSS = `
.dsm-backdrop{position:fixed;inset:0;z-index:2147483600;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px}
.dsm-dlg{width:min(420px,92vw);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l3);border-radius:14px;padding:18px;box-shadow:0 16px 48px rgb(0 0 0/.28);display:flex;flex-direction:column;gap:12px}
.dsm-title{font-size:15px;font-weight:650;color:var(--dsw-alias-label-primary);margin:0}
.dsm-text{font-size:13px;line-height:1.6;color:var(--dsw-alias-label-secondary);margin:0;word-break:break-all}
.dsm-body{display:flex;flex-direction:column;gap:4px;max-height:280px;overflow:auto}
.dsm-loading,.dsm-empty{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:4px 2px}
.dsm-err{font-size:12px;color:var(--dsw-alias-state-error-primary);padding:4px 2px}
.dsm-opt{appearance:none;display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:9px 11px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-radius:9px;font-size:12.5px;cursor:pointer;text-align:left}
.dsm-opt:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l4)}
.dsm-opt:disabled{opacity:.55;cursor:default}
.dsm-opt-cur{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent);color:var(--dsw-alias-state-business-primary)}
.dsm-opt-name{font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0}
.dsm-opt-sub{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;flex:none;margin-left:8px}
.dsm-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}
.dsm-btn{appearance:none;min-height:32px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);border-radius:9px;font-size:12px;font-weight:500;cursor:pointer}
.dsm-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsm-del{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent)}
.dsm-del:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);color:var(--dsw-alias-state-error-primary)}
.dsm-toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:2147483601;background:Canvas;color:CanvasText;border:1px solid color-mix(in srgb,CanvasText 25%,transparent);padding:9px 16px;border-radius:999px;font-size:12px;box-shadow:0 8px 24px rgb(0 0 0/.25);max-width:min(92vw,460px);cursor:pointer}
.dsm-toast-long{border-radius:14px;text-align:left;line-height:18px}
.dsm-toast-err{background:#4A1D1D;color:#FFD9D9;border:1px solid var(--dsw-alias-state-error-primary)}
.dsm-sub{position:fixed;z-index:1100;box-sizing:border-box;min-width:190px;max-width:320px;padding:4px;display:flex;flex-direction:column;gap:0;background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter,blur(40px) saturate(150%));border:1px solid var(--dsw-alias-border-inverted);border-radius:12px;box-shadow:var(--dsw-shadow-lv3)}
.dsm-sub-loading,.dsm-sub-empty{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:6px 10px}
.dsm-sub-err{font-size:12px;color:var(--dsw-alias-state-error-primary);padding:6px 10px}
.dsm-sub-item{display:flex;align-items:center;gap:8px;width:100%;min-height:36px;padding:6px 10px;border:none;border-radius:8px;background:transparent;cursor:pointer;font-size:13px;line-height:18px;color:var(--dsw-alias-label-primary);text-align:left}
.dsm-sub-item:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsm-sub-item:disabled{opacity:.5;cursor:default}
.dsm-sub-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-sub-cur{font-size:11px;color:var(--dsw-alias-state-business-primary);flex:none;margin-left:8px}
.dsm-dot{position:absolute;left:6px;top:50%;transform:translateY(-50%);width:8px;height:8px;border-radius:50%;box-sizing:border-box;cursor:pointer;pointer-events:auto;z-index:1}
.dsm-dot-manual{background:var(--dsw-alias-state-business-primary)}
.dsm-drag-source{opacity:.48}
.dsm-drop-target{position:relative;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent)!important;outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px;border-radius:8px}
.dsm-drop-target::after{content:'移动到这里';position:absolute;right:8px;top:50%;transform:translateY(-50%);padding:1px 7px;border-radius:9px;background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary-foreground);font-size:10px;font-weight:600;line-height:16px;pointer-events:none}
.dsm-drag-busy{cursor:progress!important}
.dsm-trash{margin-top:18px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:14px}
.dsm-trash-h{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
.dsm-trash-h h3{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);margin:0}
.dsm-trash-count{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dsm-trash-list{display:flex;flex-direction:column;gap:6px;max-height:260px;overflow:auto}
.dsm-trash-row{display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-layer-2)}
.dsm-trash-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;color:var(--dsw-alias-label-primary)}
.dsm-trash-missing{flex:none;margin-left:6px;padding:1px 6px;border-radius:9px;font-style:normal;font-size:10.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2)}
.dsm-trash-date{font-size:11px;color:var(--dsw-alias-label-tertiary);flex:none;white-space:nowrap}
.dsm-trash-actions{display:flex;gap:6px;flex:none}.dsm-trash-actions .archv-btn{min-width:72px}
.dsm-trash-empty{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:6px 2px}
.dsm-storage-sum{font-size:12px;color:var(--dsw-alias-label-secondary);margin-bottom:10px}
.dsm-storage-list{display:flex;flex-direction:column;gap:6px}
.dsm-storage-row{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-layer-2)}
.dsm-storage-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;color:var(--dsw-alias-label-primary)}
.dsm-storage-bar{flex:0 0 96px;height:6px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.dsm-storage-fill{display:block;height:100%;border-radius:999px;background:var(--dsw-alias-state-business-primary)}
.dsm-storage-size{font-size:12px;color:var(--dsw-alias-label-secondary);flex:none;white-space:nowrap}
.dsm-storage-count{font-size:11px;color:var(--dsw-alias-label-tertiary);flex:none;white-space:nowrap;max-width:32%;overflow:hidden;text-overflow:ellipsis}
.maint-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 8px}
.maint-note{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.mv-sheet-actions{display:flex;align-items:center;gap:6px}
.aa-check{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.aa-check input{width:15px;height:15px;accent-color:var(--dsw-alias-state-business-primary);cursor:pointer;flex:none}
/* ---- 血缘分层披露（issue #6）：行内徽标 ---- */
.dsm-lineage-pick{display:flex;flex-direction:column;gap:6px;margin:8px 0}
.dsm-lineage-pick-btn{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));border-radius:8px;background:transparent;color:inherit;cursor:pointer;font-size:12px;text-align:left}
.dsm-lineage-pick-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.08))}
.dsm-lineage-sum{font-size:12px;opacity:.75;margin:6px 0;display:flex;align-items:center;gap:6px;overflow:hidden}
.dsm-lineage-tree{display:flex;flex-direction:column;gap:2px;margin:8px 0;max-height:340px;overflow:auto}
.dsm-lineage-row{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:8px;font-size:12px;min-height:28px}
.dsm-lineage-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.08))}
.dsm-lineage-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-lineage-kids,.dsm-lineage-size{font-size:11px;opacity:.65;white-space:nowrap}
.dsm-lineage-livechip{font-size:10px;padding:1px 6px;border-radius:9px;background:rgba(234,179,8,.18);color:#A16207;white-space:nowrap}
.dsm-lineage-acts{display:flex;gap:4px}
.dsm-kids-badge{appearance:none;display:inline-flex;align-items:center;gap:4px;margin-left:auto;padding:1px 7px;border:none;border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);color:var(--dsw-alias-state-business-primary);font-size:10px;font-weight:600;line-height:15px;cursor:pointer;flex:none;pointer-events:auto}
/* issue #32：caret 用旋转而不是切 ▸/▾ 字符——字符替换是瞬跳，旋转才有方向感。 */
.dsm-kids-caret{width:0;height:0;flex:none;border-left:4px solid currentColor;border-top:3px solid transparent;border-bottom:3px solid transparent;transition:transform .16s ease}
.dsm-kids-badge.dsm-open .dsm-kids-caret{transform:rotate(90deg)}
.dsm-kids-n{font-variant-numeric:tabular-nums}
/* 引导线挂在容器上而不是每行：行与行之间有 2px 间隙，逐行画会被切成虚线。 */
.dsm-subs{position:relative;display:flex;flex-direction:column;gap:2px;padding:2px 0 6px 26px;pointer-events:auto;animation:dsm-subs-in .18s ease-out}
.dsm-subs::before{content:'';position:absolute;left:26px;top:2px;bottom:6px;width:1px;background:var(--dsw-alias-border-l2);pointer-events:none}
@keyframes dsm-subs-in{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
@keyframes dsm-sub-in{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:none}}
.dsm-sub-enter{animation:dsm-sub-in .16s ease-out both}
.dsm-sub-row{display:flex;align-items:center;gap:8px;min-height:24px;padding-right:6px;border-radius:7px;font-size:11.5px;color:var(--dsw-alias-label-secondary);position:relative}
.dsm-sub-row:hover{background:var(--dsw-alias-interactive-bg-hover);cursor:pointer}
.dsm-sub-row:hover .dsm-sub-name{color:var(--dsw-alias-label-primary)}
.dsm-sub-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-sub-row .dsm-sub-name{flex:0 1 auto}
.dsm-sub-unnamed{color:var(--dsw-alias-label-tertiary)}
/* 骨架条：定宽占位 + transform 扫光（只走合成层，不做逐帧重绘）。 */
.dsm-sub-row .dsm-sub-skeleton{position:relative;flex:0 0 auto;width:56%;height:9px;border-radius:5px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.dsm-sub-skeleton::after{content:'';position:absolute;inset:0;transform:translateX(-100%);background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--dsw-alias-label-tertiary) 18%,transparent),transparent);animation:dsm-shimmer 1.2s ease-in-out infinite}
@keyframes dsm-shimmer{to{transform:translateX(100%)}}
.dsm-sub-meta{flex:none;margin-left:auto;font-size:10.5px;opacity:.8}
.dsm-sub-live .dsm-sub-meta{color:var(--dsw-alias-state-warn-primary);opacity:1;font-weight:600}
.dsm-sub-acts{display:none;align-items:center;gap:4px;flex:none}
.dsm-sub-row:hover .dsm-sub-acts,.dsm-sub-row:focus-within .dsm-sub-acts{display:inline-flex}
.dsm-sub-btn{appearance:none;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);border-radius:6px;padding:1px 6px;font:inherit;font-size:10.5px;line-height:16px;cursor:pointer}
.dsm-sub-btn:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l3)}
.dsm-sub-btn-danger{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,transparent)}
.dsm-sub-note{font-size:11px;color:var(--dsw-alias-label-tertiary);padding:2px 0}
.dsm-kids-badge:hover{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent)}
.dsm-row-sub{position:relative;transform:translateX(calc(10px + var(--dsm-indent,0px)));transition:transform .15s ease}
.dsm-row-sub::before{content:'';position:absolute;left:calc(-6px - var(--dsm-indent,0px));top:0;bottom:0;width:2px;border-radius:1px;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 30%,transparent);pointer-events:none}
.dsm-tag{display:inline-flex;align-items:center;margin-left:auto;padding:1px 7px;border-radius:9px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-tertiary);font-size:10px;font-weight:500;line-height:15px;flex:none;pointer-events:auto;border:none;cursor:default}
.dsm-tag-fork{cursor:pointer;background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-state-success-primary);font-weight:600}
.dsm-tag-fork:hover{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 20%,transparent)}
/* 旁支（0.3+）：不可点的血缘标记，紧跟标题，不抢右侧 meta/按钮的位置。 */
.dsm-tag-side{margin-left:6px;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent);color:var(--dsw-alias-state-business-primary);font-weight:600}
.dsm-row-flash{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px;border-radius:8px;transition:outline-color .6s ease}
/* 徽标/标签统一显隐（对齐「子代理折叠」的节奏）：默认一律隐藏，维持 DSH
   原生行外观；行鼠标悬停或键盘聚焦时才显示标签（.dsm-tag），选中行不再
   常驻子代理标签；子代理计数徽标（.dsm-kids-badge）在选中或展开时也保留。
   display 切换不占位：隐藏时标题拿全宽，悬停时才让位。 */
[role="treeitem"]>.dsm-kids-badge,[role="treeitem"]>.dsm-tag{display:none}
[role="treeitem"]:hover>.dsm-kids-badge,[role="treeitem"]:hover>.dsm-tag,
[role="treeitem"].dsm-row-active>.dsm-kids-badge,
[role="treeitem"].dsm-row-open>.dsm-kids-badge,
[role="treeitem"]:focus-within>.dsm-kids-badge,[role="treeitem"]:focus-within>.dsm-tag{display:inline-flex}
@media (hover:none){[role="treeitem"]>.dsm-tag{display:inline-flex}}
@media (prefers-reduced-motion:reduce){.dsm-row-sub{transition:none}.dsm-row-flash{transition:none}.dsm-subs,.dsm-sub-enter{animation:none}.dsm-sub-skeleton::after{animation:none}.dsm-kids-caret{transition:none}}
@media (max-width:640px){.dsm-storage-bar{display:none}.dsm-storage-count{max-width:40%}}
`

// Shared status-dot state so the ⋯-menu "标记未读" action can toggle the
// manual flag and trigger a repaint without coupling the two installers.
const DSM_KEY_MANUAL = 'dsm-manual-unread-v1'
let dsmManualUnread = null
let dsmRepaintDots = null
function dsmLoadManual() {
  if (dsmManualUnread) return dsmManualUnread
  try { dsmManualUnread = new Set(JSON.parse(localStorage.getItem(DSM_KEY_MANUAL) || '[]')) } catch (e) { dsmManualUnread = new Set() }
  return dsmManualUnread
}
function dsmSaveManual() { try { localStorage.setItem(DSM_KEY_MANUAL, JSON.stringify([...dsmLoadManual()])) } catch (e) {} }
function dsmToggleManual(id) {
  const s = dsmLoadManual()
  if (s.has(id)) s.delete(id); else s.add(id)
  dsmSaveManual()
  if (dsmRepaintDots) dsmRepaintDots()
}

// Recycle-bin membership (session ids currently in 回收站). The sidebar
// status-dot installer uses this to hide trashed sessions so they don't show
// up under DSH's "未分组" group. Loaded from the backend on a throttle and
// updated optimistically when our own ⋯-menu deletes a session.
let dsmTrashIds = null
// issue #16：回收站按 cwd 的条数（host 随 sidebar-state 下发）。折叠分组下
// 上游把 group.sessions 收回成空数组，展开计数只能靠它来扣掉插件会隐藏的行。
let dsmTrashCountByCwd = null
let dsmServerPurgedIds = new Set()
let dsmAuthoritativeTitles = new Map()
let dsmTrashTick = 0
let dsmCapabilities = null
// 血缘分层披露（issue #6）：服务端血缘分类 + 本地视图状态。
// dsmLineage: id → { origin, parentSession, delegationDepth, empty }
const dsmLineage = new Map()
// v3.6.2：host 预热是否还在途（sidebar-state/sessions 的 warmPending 旗标）。
// 在途 → 侧栏轮询从 32s 台阶收紧到每拍（4s），标题/血缘一补齐就浮现；
// 完成瞬间（true→false）触发一次性回调（面板自动补刷新，见 dsmOnWarmDone）。
// T1（3.7.0）：空白精判并入同一「后台忙闲」信号——两者都落地才算完成，
// 面板只补刷一次（而不是 warm/refine 各刷一遍）。
let dsmWarmPending = false
let dsmRefinePending = false
let dsmTrashRetryTimer = null
const dsmWarmDoneHooks = new Set()
function dsmOnWarmDone(fn) {
  dsmWarmDoneHooks.add(fn)
  return () => dsmWarmDoneHooks.delete(fn)
}
// T2（3.7.0）：排队移动终局通知。已见集合只为本浏览器多 tab 即时去重；服务端
// 保留到 ack（pop 式会被「没弹就关页面」丢通知），ack 失败无害、7 天 TTL 兜底。
const DSM_KEY_SEEN_NOTICES = 'dsm-move-notices-seen-v1'
let dsmSeenNotices = null
function dsmLoadSeenNotices() {
  if (dsmSeenNotices) return dsmSeenNotices
  try { dsmSeenNotices = new Set(JSON.parse(localStorage.getItem(DSM_KEY_SEEN_NOTICES) || '[]').map(String)) } catch (e) { dsmSeenNotices = new Set() }
  return dsmSeenNotices
}
function dsmSaveSeenNotices(set) {
  try { localStorage.setItem(DSM_KEY_SEEN_NOTICES, JSON.stringify([...set].slice(-200))) } catch (e) {}
}
// 通知唯一出口：侧栏通道优先（页面级可见），面板 hook 兜底，都不可用时
// console.warn——宁可吵，不可无声（copy-guard 锁住 moveNotices 只能走这里）。
let dsmNotifySink = null
const dsmNoticeHooks = new Set()
function dsmNotify(text, kind) {
  if (!text) return
  if (dsmNotifySink && !sidebarAdapter.disabled) { try { dsmNotifySink(text, kind); return } catch (e) { /* fall through */ } }
  let done = false
  try { for (const fn of dsmNoticeHooks) { fn(text, kind); done = true } } catch (e) {}
  if (!done) { try { console.warn('[dsh-sessions-manager] ' + text) } catch (e) {} }
}
function dsmOnNotice(fn) { dsmNoticeHooks.add(fn); return () => dsmNoticeHooks.delete(fn) }
// 空白会话的侧栏显隐（3.8.1）：上游 sessionVisible() 只过滤「已知 blank 且非当前」
// 的行；而服务端对没有投影缓存记录的冷会话按 `blank ?? false` 处理（未知 ⇒ 非空），
// 这类行仍会被渲染出来。所以插件这层规则保留，只把「当前会话」排除在外——
// 那是用户刚点「新建」的那一条，藏掉它等于把当前对话从侧栏抹掉（issue #21）。
// 只隐藏，永不删除；子代理行按 DSH 设计不进侧栏（ui-subagent README 明文
// "omitted from the ordinary sidebar"），收纳由上游完成，插件侧不做。
// 会话 ⋯ 菜单实际启用的通道：'contextMenus'（0.2.2+ 官方数据注册）/
// 'dom'（旧版 DOM 注入）/ null（尚未判定）。随能力探测一并上报给 host，
// 用户报「菜单三项不见了」时不必打开 devtools 就能定位走的是哪条路。
let dsmMenuMode = null
// 界面自证：只统计计数与令牌解析值，不采集任何标题/正文。渲染层的问题（右图标
// 变两颗、行没渲染、令牌失效）只有这里看得见，host 侧无法反推；排障时一次
// `/archived-sessions/capabilities` 就能拿到现场，不必打开 devtools。
function dsmCollectUiProbe() {
  try {
    if (typeof document === 'undefined') return null
    const count = (sel) => { try { return document.querySelectorAll(sel).length } catch (e) { return 0 } }
    const navRow = document.querySelector('[data-dsh-nav-sessions]')
    const navOwn = navRow ? navRow.querySelectorAll('svg[data-dsm-nav-icon]').length : 0
    const navIcons = navRow ? navRow.querySelectorAll('svg').length : 0
    const css = getComputedStyle(document.body || document.documentElement)
    const token = (name) => String(css.getPropertyValue(name) || '').trim().slice(0, 40)
    return {
      navSection: navRow ? 1 : 0,
      navIcons,
      navOwn,
      navFallback: Math.max(0, navIcons - navOwn),
      navIconRenders: dsmNavIconRenders,
      sessionRows: count('[role="treeitem"][data-row-key^="session:"]'),
      workspaceRows: count('[role="treeitem"][data-row-key^="workspace:"]'),
      overflowRows: count('[data-row-key^="overflow:"]'),
      stateDots: count('[data-row-key^="session:"] [data-state]'),
      tokenBgLayer2: token('--dsw-alias-bg-layer-2'),
      tokenWarn: token('--dsw-alias-state-warn-primary'),
    }
  } catch (e) { return null }
}
async function dsmLoadCapabilities() {
  try {
    const body = { menuMode: dsmMenuMode || 'pending' }
    const probe = dsmCollectUiProbe()
    if (probe) body.uiProbe = probe
    dsmCapabilities = await postJSON('/archived-sessions/capabilities', body)
  } catch (e) { /* unknown stays safely unavailable */ }
  return dsmCapabilities
}
function dsmReportMenuMode(mode) {
  dsmMenuMode = mode
  dsmLoadCapabilities().catch(() => {})
}
function dsmActionCapability(name, legacy) {
  const source = dsmCapabilities && dsmCapabilities.actions
  return source ? (source[name] || (legacy && source[legacy]) || null) : null
}
async function dsmLoadTrashIds() {
  try {
    const r = await postJSON('/archived-sessions/sidebar-state', {})
    dsmTrashIds = new Set(((r && r.trashedSessionIds) || []).map(String))
    // issue #16：折叠分组的展开计数要用「组内总数 − 本组回收站条数」，
    // 这份按 cwd 的统计由 host 计算后随同一响应下发（老 host 没有该字段 → null）。
    dsmTrashCountByCwd = r && r.trashedCountByCwd && typeof r.trashedCountByCwd === 'object'
      ? new Map(Object.entries(r.trashedCountByCwd).map(([k, v]) => [String(k), Number(v) || 0]))
      : null
    dsmServerPurgedIds = new Set(((r && r.purgedSessionIds) || []).map(String))
    // 服务器已确认的乐观标记随即清除；未被确认的标记最多存活到下次刷新，
    // 绝不永久压住后来同 id 的新会话。
    for (const id of [...dsmPendingPurged]) {
      if (dsmServerPurgedIds.has(id)) dsmPendingPurged.delete(id)
    }
    dsmAuthoritativeTitles = new Map(Object.entries((r && r.titles) || {}).map(([id, title]) => [String(id), String(title)]))
    dsmLineage.clear()
    for (const [id, info] of Object.entries((r && r.lineage) || {})) {
      if (info && typeof info === 'object') dsmLineage.set(String(id), info)
    }
    dsmStateVersion++
    // v3.6.2：预热完成的瞬间广播一次（面板挂自动补刷新；侧栏靠节拍恢复 32s）。
    // T1：旧 host 无 refinePending 字段 → !!undefined===false，节拍/广播语义
    // 与 3.6.2 完全一致（新 client 绝不在旧 host 上疯轮询）。
    const wasBusy = dsmWarmPending || dsmRefinePending
    dsmWarmPending = !!(r && r.warmPending)
    dsmRefinePending = !!(r && r.refinePending)
    if (wasBusy && !(dsmWarmPending || dsmRefinePending)) { try { for (const fn of dsmWarmDoneHooks) fn() } catch (e) { /* hook 出错不断主流程 */ } }
    // T2：投递计划（最多 2 条 + 省略句）——先同步写已见再弹（同浏览器第二个 tab
    // 立刻看不到重复），ack 尽力清理（旧 host 无此路由 → 404 静默）。
    {
      const plan = noticeToastPlan(r && r.moveNotices, dsmLoadSeenNotices(), 2)
      if (plan.ackIds.length) {
        const seen = dsmLoadSeenNotices()
        for (const id of plan.ackIds) seen.add(id)
        dsmSaveSeenNotices(seen)
        dsmNotify(plan.text, plan.kind)
        postJSON('/archived-sessions/pending-moves/notices/ack', { ids: plan.ackIds }).catch(() => {})
      }
    }
    if (dsmRepaintDots) dsmRepaintDots()
  } catch (e) {
    /* keep last known set */
    // v3.6.2 C：失败不再等下一个 32s 台阶——2s 后快速重试一次（已有待重试则跳过）。
    if (dsmTrashRetryTimer == null) {
      dsmTrashRetryTimer = setTimeout(() => { dsmTrashRetryTimer = null; dsmLoadTrashIds() }, 2000)
      if (typeof dsmTrashRetryTimer.unref === 'function') dsmTrashRetryTimer.unref()
    }
  }
  return dsmTrashIds
}

// Permanently-hidden set: sessions the user hard-purged from the 回收站. The
// SERVER is the single source of truth: sidebar-state only reports tombstones
// whose ids are NOT currently present, so a same-id session recreated later is
// unhidden automatically (the tombstone must never permanently suppress a new
// session). dsmPendingPurged only carries this tab's optimistic marks until
// the next server fetch acks them — no localStorage persistence, so a stale
// tombstone can never outlive its server record. (dsmServerPurgedIds is
// declared with the trash-state group above.)
const dsmPendingPurged = new Set()
// 侧栏权威数据的版本号：回收站 / 墓碑 / 血缘 / 权威标题任一变化就 +1。
// paint 用它缓存派生集合——否则每一帧都要重建一次 purged Set 和
// 「父会话 → 子代理数」映射，而这两样在一帧内几乎永远没变。
let dsmStateVersion = 0
function dsmLoadPurged() {
  return new Set([...dsmServerPurgedIds, ...dsmPendingPurged])
}
function dsmMarkPurged(ids) {
  ids.forEach((id) => dsmPendingPurged.add(String(id)))
  dsmStateVersion++
  if (dsmRepaintDots) dsmRepaintDots()
}

// ---- Sidebar injection adapter (versioned, safe-degrading) ----------------
// 每一处脆弱的 DOM / React fiber 识别都收敛到这个 adapter：识别规则集中、
// 可版本化（上游改版时 bump version 并只改这里），并且**可安全降级**——
// 识别连续落空说明上游内部结构变了，此时 adapter 自动停用全部注入，
// 绝不把半残行为强加到官方侧栏上（拖拽 / 标题同步 / 状态圆点一并停用）。
const SIDEBAR_ADAPTER_VERSION = 3
const SIDEBAR_ADAPTER_MAX_MISSES = 200

// 侧栏注入的整场清退：移除我们加到 DSH 侧栏 DOM 里的所有节点（状态圆点 /
// 子代理徽标 / 就地子列表 / fork·空白 tag），并还原被隐藏的空分组。
// 两个调用时机：adapter 因上游结构连续未识别而停用（此刻残留的是「半残」
// 节点，必须整体撤下而不是留在官方侧栏上错位显示），以及插件 effect 卸载。
// 只按自己的 data-dsm-* 标记删除，绝不碰 DSH 自己的节点。
// 侧栏观察器：细监听挂列表根，粗监听留 body 只看 childList。
// 为什么不能直接监听整个 body：助手流式吐字时，正文每帧都在变，body 级监听
// 照样回调，于是侧栏的 paint / decorateRows 被逐帧唤醒——而侧栏一个字没动。
// 实测 2 秒流式输出触发 121 次回调，收窄到列表根后是 0 次。
// 粗监听只做一次 O(1) 的「根还在不在」判断，上游重挂侧栏时立刻重新绑定，
// 不必等兜底 tick。回调里的查询口径仍是全文档，收窄的只是「何时该干活」。
function dsmObserveSidebar(onChange, options) {
  const fine = new MutationObserver(onChange)
  let root = null
  const bind = () => {
    let next = null
    try { next = document.querySelector('[role="tree"]') } catch (e) { next = null }
    if (next === root) return
    fine.disconnect()
    root = next
    // 列表尚未渲染时退回 body，等粗监听发现真正的根再收窄。
    fine.observe(root || document.body, options)
  }
  bind()
  const coarse = new MutationObserver(() => {
    if (sidebarWatchNeedsRebind(root, document.body)) bind()
  })
  coarse.observe(document.body, { childList: true, subtree: true })
  return { rebind: bind, dispose: () => { fine.disconnect(); coarse.disconnect() } }
}
function dsmTeardownSidebarAug() {
  if (typeof document === 'undefined') return
  const selectors = ['[data-dsm-dot]', '[data-dsm-kids]', '[data-dsm-subs]', '[data-dsm-tag]']
  for (const sel of selectors) {
    try { document.querySelectorAll(sel).forEach((el) => el.remove()) } catch (e) { /* best-effort */ }
  }
  try {
    // issue #16：被隐藏的会话行与展开按钮在卸载时还原——adapter 停用（上游
    // 改版）或插件停用后，不能把「看不见的会话」留在官方侧栏上。
    document.querySelectorAll('[data-dsm-hidden]').forEach((row) => {
      row.style.display = ''
      row.removeAttribute('data-dsm-hidden')
    })
    document.querySelectorAll('[data-dsm-overflow-hidden], [data-dsm-overflow-base]').forEach((btn) => {
      // 文案可能被我们改写过：dataset 里存着上游原文，卸载时连文案一起还原。
      const base = btn.getAttribute('data-dsm-overflow-base')
      if (base != null && btn.textContent !== base) btn.textContent = base
      btn.style.display = ''
      btn.removeAttribute('data-dsm-overflow-hidden')
      btn.removeAttribute('data-dsm-overflow-base')
      btn.removeAttribute('data-dsm-overflow-write')
      btn.removeAttribute('data-dsm-overflow-ver')
    })
    // issue #27：隐藏规则在样式表里，必须一并撤掉——否则插件停用后
    // 「展开其余 N 个会话」会被一条孤儿规则永久藏住，那些会话再也点不开。
    document.querySelectorAll('[data-dsm-overflow-hide]').forEach((el) => el.remove())
  } catch (e) { /* best-effort */ }
  try {
    document.querySelectorAll('[data-dsm-group-hidden]').forEach((owner) => {
      owner.style.display = owner.dataset.dsmPrevDisplay || ''
      owner.removeAttribute('data-dsm-group-hidden')
      delete owner.dataset.dsmPrevDisplay
    })
  } catch (e) { /* best-effort */ }
}

function createSidebarAdapter() {
  let disabled = false
  let misses = 0
  const findFiber = (el) => {
    const k = Object.keys(el).find((kk) => kk.startsWith('__reactFiber') || kk.startsWith('__reactInternalInstance'))
    return k ? el[k] : null
  }
  // 识别一行侧栏树节点：返回 { node, group }（会话行 / 工作区标题行）。
  // 两种都没有 = 识别落空，累计到阈值即整体停用。
  const recognize = (row) => {
    const out = { node: null, group: null }
    if (disabled || !row || typeof row !== 'object') return out
    let f = findFiber(row)
    let guard = 0
    while (f && guard++ < 300) {
      const props = f.memoizedProps
      if (props && props.node && typeof props.node === 'object') out.node = props.node
      // DSH 的会话行接收 `node`，工作区标题行（ProjectRowItem）接收 `group`。
      if (props && props.group && typeof props.group === 'object') out.group = props.group
      f = f.return
    }
    if (!out.node && !out.group) {
      if (++misses >= SIDEBAR_ADAPTER_MAX_MISSES && !disabled) {
        disabled = true
        // 停用 = 承认对上游结构失去认知：此刻侧栏上残留的注入节点已经失去
        // 幂等维护（paint 不再跑），必须整体撤下，绝不能把半残行为留在
        // 官方 UI 上。
        dsmTeardownSidebarAug()
        try { console.warn('[dsh-sessions-manager] 侧栏注入 adapter v' + SIDEBAR_ADAPTER_VERSION + ' 已停用：未识别到已知的 DSH 侧栏节点结构（上游可能已改版）') } catch (e) {}
      }
    } else if (misses > 0) {
      misses = 0
    }
    return out
  }
  // 只取 `group` 的静默识别：命中即停，**不参与 miss 预算**。展开计数的
  // workspace 行识别属非关键路径（拿不到就保持上游原文案），不能让它的落空
  // 把整套侧栏增强熔断；命中即返也省掉继续上溯整条 fiber 链。
  const recognizeGroupQuiet = (row) => {
    if (disabled || !row || typeof row !== 'object') return null
    let f = findFiber(row)
    let guard = 0
    while (f && guard++ < 300) {
      const props = f.memoizedProps
      if (props && props.group && typeof props.group === 'object') return props.group
      f = f.return
    }
    return null
  }
  return {
    version: SIDEBAR_ADAPTER_VERSION,
    get disabled() { return disabled },
    findFiber,
    recognize,
    recognizeGroupQuiet,
  }
}
const sidebarAdapter = createSidebarAdapter()

// apply(ctx) 可能被再次调用（HMR / profile 重载）：用模块级守卫保证观察器、
// 定时器与 document 级监听器只装一份，绝不叠加（叠加会造成重复提示与后台 CPU 增长）。
let sidebarMenuAugInstalled = false
function installSidebarSessionMenuAug(ctx) {
  if (typeof document === 'undefined') return
  if (sidebarMenuAugInstalled) return
  sidebarMenuAugInstalled = true
  const AUG = 'data-dsm-aug'
  let styleInjected = false
  let activeSubClose = null
  let hoverTimer = null

  // Walk the React fiber chain from the portalled menu element up to the
  // SessionNodeItem component, which carries `node.id` (the session id).
  // Portalled menus are one-off surfaces: fiber walking here does NOT count
  // toward the row adapter's miss budget (a non-session menu is normal, not a
  // sign of upstream drift).
  const sessionInfoFromMenu = (menuEl) => {
    let f = sidebarAdapter.findFiber(menuEl)
    let guard = 0
    while (f && guard++ < 300) {
      const p = f.memoizedProps
      if (p && p.node && typeof p.node.id === 'string' && p.node.id) {
        return { id: p.node.id, cwd: p.node.cwd || p.node.workspacePath || null }
      }
      f = f.return
    }
    return null
  }
  const closeMenu = () => {
    try { document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) } catch (e) {}
    try { document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })) } catch (e) {}
  }
  const escapeHtml = (s) => {
    const d = document.createElement('div')
    d.textContent = s == null ? '' : String(s)
    return d.innerHTML
  }
  const toast = (msg) => {
    const t = document.createElement('div')
    const text = String(msg == null ? '' : msg)
    t.className = 'dsm-toast' + (text.length > 28 ? ' dsm-toast-long' : '')
    t.textContent = text
    t.title = '点击关闭'
    t.setAttribute('role', 'status')
    document.body.appendChild(t)
    // 停留时长按字数给（固定 2.6s 读不完排队/失败类文案），并允许点击提前关闭。
    let killTimer = null
    const kill = () => { if (killTimer) clearTimeout(killTimer); t.remove() }
    killTimer = setTimeout(kill, toastDurationFor(text))
    t.addEventListener('click', kill)
  }
  const ensureStyle = () => {
    if (styleInjected) return
    const s = document.createElement('style')
    s.dataset.dsm = 'aug'
    s.textContent = SIDEBAR_AUG_CSS
    document.head.appendChild(s)
    styleInjected = true
  }
  const closeMoveSubmenu = () => {
    if (activeSubClose) { const f = activeSubClose; activeSubClose = null; f() }
  }
  const openMoveSubmenu = (moveBtn, info) => {
    ensureStyle()
    closeMoveSubmenu()
    const sub = document.createElement('div')
    sub.className = 'dsm-sub'
    sub.setAttribute('role', 'menu')
    sub.setAttribute('data-dsm-sub', '')
    sub.innerHTML = '<div class="dsm-sub-loading">加载工作区…</div>'
    const r = moveBtn.getBoundingClientRect()
    // Fixed-position card: once the async content renders it can be tall or
    // wide enough to hang past the viewport edges, so re-clamp both anchors
    // against the rendered size.
    const placeSub = () => {
      sub.style.top = Math.max(8, Math.min(Math.round(r.top - 4), window.innerHeight - sub.offsetHeight - 8)) + 'px'
      sub.style.left = Math.max(8, Math.min(Math.round(r.right + 10), window.innerWidth - sub.offsetWidth - 8)) + 'px'
    }
    document.body.appendChild(sub)
    placeSub()
    const closeSub = () => {
      activeSubClose = null
      if (sub.parentNode) sub.remove()
      document.removeEventListener('mousedown', onDocDown, true)
      window.removeEventListener('blur', closeSub)
    }
    const onDocDown = (e) => {
      if (sub.contains(e.target) || moveBtn.contains(e.target)) return
      closeSub()
    }
    // Keep DSH's own outside-click handler from closing the parent menu while
    // the pointer is over our submenu (it lives outside the portalled card).
    sub.addEventListener('mousedown', (e) => e.stopPropagation())
    // Hover bridging: moving from the trigger button across the 10px gap to
    // the submenu must not dismiss it; entering the submenu cancels the
    // pending close timer set on the button's mouseleave.
    sub.addEventListener('mouseenter', () => { if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null } })
    sub.addEventListener('mouseleave', () => { hoverTimer = setTimeout(() => closeSub(), 160) })
    setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0)
    window.addEventListener('blur', closeSub)
    activeSubClose = closeSub
    Promise.all([
      postJSON('/archived-sessions/workspaces', {}),
      postJSON('/archived-sessions/sessions', {}),
    ]).then(([ws, sess]) => {
      const items = ws.items || []
      const cur = (sess.items || []).find((x) => x.sessionId === info.id)
      const curPath = cur ? cur.workspacePath : (info.cwd || null)
      if (!items.length) { sub.innerHTML = '<div class="dsm-sub-empty">（暂无可用工作区）</div>'; placeSub(); return }
      sub.innerHTML = ''
      items.forEach((w) => {
        const isCur = !!curPath && w.path === curPath
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'dsm-sub-item'
        b.setAttribute('role', 'menuitem')
        b.disabled = isCur
        const name = document.createElement('span')
        name.className = 'dsm-sub-name'
        name.textContent = w.title || pathName(w.path) || w.workspaceId
        b.appendChild(name)
        if (isCur) {
          const c = document.createElement('span')
          c.className = 'dsm-sub-cur'
          c.textContent = '当前'
          b.appendChild(c)
        }
        b.addEventListener('click', (e) => {
          e.stopPropagation()
          e.preventDefault()
          closeSub()
          closeMenu()
          postActiveAware('/archived-sessions/move', { sessionId: info.id, targetPath: w.path, targetWorkspaceId: w.workspaceId })
            .then((r) => {
              // 会话被 DSH 打开（活跃/未关闭）时服务端只登记排队：磁盘与工作区分组都没动。
              // 这条路径原先无条件报「移动成功」——2026-09-10 用户报的「说移动成功但还在
              // 原工作区」就是这个。必须按服务端结果如实说明。
              const label = w.title || pathName(w.path) || '目标工作区'
              if (r && r.queued) {
                toast(r.notes && r.notes.length ? r.notes.join(' ') : '该会话仍被 DSH 占用，已排队待移动；释放后会自动完成。')
                return
              }
              toast(r && r.already ? `已在「${label}」` : `已移到「${label}」`)
            })
            .catch((ee) => toast('移动失败：' + String((ee && ee.message) || ee)))
        })
        sub.appendChild(b)
      })
      placeSub()
    }).catch((e) => {
      sub.innerHTML = '<div class="dsm-sub-err">' + escapeHtml(String((e && e.message) || e)) + '</div>'
      placeSub()
    })
  }
  const openDeleteConfirm = (id) => {
    ensureStyle()
    const backdrop = document.createElement('div')
    backdrop.className = 'dsm-backdrop'
    const dlg = document.createElement('div')
    dlg.className = 'dsm-dlg'
    dlg.innerHTML = '<h3 class="dsm-title">删除会话</h3><p class="dsm-text">确认将该会话移入回收站？可在「设置 → 会话管理 → 回收站」中恢复或彻底删除。</p><div class="dsm-actions"><button type="button" class="dsm-btn" data-role="cancel">取消</button><button type="button" class="dsm-btn dsm-del" data-role="ok">移入回收站</button></div>'
    backdrop.appendChild(dlg)
    document.body.appendChild(backdrop)
    const close = () => backdrop.remove()
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close() })
    dlg.querySelector('[data-role=cancel]').addEventListener('click', close)
    dlg.querySelector('[data-role=ok]').addEventListener('click', () => {
      close()
      postJSON('/archived-sessions/delete', { sessionId: id })
        .then(() => {
          if (dsmTrashIds) dsmTrashIds.add(String(id))
          if (dsmRepaintDots) dsmRepaintDots()
          toast('已移入回收站')
        })
        .catch((e) => toast('删除失败：' + String((e && e.message) || e)))
    })
  }
  // ── 0.2.2+：官方 contextMenus 数据注册 ────────────────────────────────
  //
  // DSH 0.2.2 把会话菜单换成「数据注册 + portal 渲染」：弹层挂在 body 下是一棵
  // 独立 React 树，fiber 祖先链里没有会话行组件，`props.node.id` 永远取不到 ——
  // 3.7.10 的 DOM 增强因此在 0.2.2 上完全失效（issue #28）。官方同时给了
  // `ctx.contextMenus.register({ target: 'session' })`：sessionId 由宿主直接
  // 给出，菜单项也由宿主渲染，不再依赖任何 DOM 形状。
  const contextMenuSvc = () => {
    try { return ctx && typeof ctx.get === 'function' ? ctx.get('contextMenus') : null } catch (e) { return null }
  }
  // 移动会话的子菜单要工作区清单。0.2.2-rc.3 起的 registry 给每条贡献的 resolve 定了
  // 预算（Config.resolutionTimeoutMs 默认 1000ms；rc.5 复核同一份 client 产物，
  // 预算未变）：超时按失败处理，菜单项会直接
  // 消失并弹一条失败提示。所以 resolve 一律**同步**只读缓存，绝不在里面等网络：
  // 缓存空就返回一个 disabled 项，同时在后台预热，下次打开菜单即可用。
  // 收藏状态搭同一份快照：/archived-sessions/sessions 的每一项已由 host 注解
  // `starred`（src/index.js allSessionItems），所以 ⋯ 菜单的「收藏 / 取消收藏」
  // 既不需要新路由，也不需要异步 resolve（rc.3 的 1s 预算）。
  let menuSnapshot = { at: 0, workspaces: [], sessionPath: new Map(), starred: new Set() }
  let menuSnapshotLoading = null
  const MENU_SNAPSHOT_TTL = 30000
  // 本地刚改过星标的会话：菜单快照的刷新请求可能早于这次写入发出、晚于它返回，
  // 直接把服务端的旧状态盖回来，刚点的「收藏」就会当场变回原文案。这里按时间
  // 兜一层：窗口内以本地为准，过期条目在下次构建快照时顺手清掉。
  const starLocal = new Map()
  // 与 MENU_SNAPSHOT_TTL 一致：超过这个时长的写入不算「刚点过」，交回服务端真值。
  const STAR_LOCAL_TTL = 30000
  // 收藏改完立刻回写快照：同一次会话里 TTL 内再开菜单很常见，文案不能等下次刷新。
  const setStarSnapshot = (id, starred) => {
    const next = new Set(menuSnapshot.starred)
    if (starred) next.add(id)
    else next.delete(id)
    starLocal.set(id, { starred, at: Date.now() })
    menuSnapshot = { ...menuSnapshot, starred: next }
  }
  const refreshMenuSnapshot = () => {
    if (menuSnapshotLoading) return menuSnapshotLoading
    menuSnapshotLoading = (async () => {
      try {
        const [ws, sess] = await Promise.all([
          postJSON('/archived-sessions/workspaces', {}),
          postJSON('/archived-sessions/sessions', {}),
        ])
        const sessionPath = new Map()
        const serverStarred = []
        for (const item of (sess && sess.items) || []) {
          if (!item || item.sessionId == null) continue
          const id = String(item.sessionId)
          if (typeof item.workspacePath === 'string') sessionPath.set(id, item.workspacePath)
          if (item.starred === true) serverStarred.push(id)
        }
        // 在途刷新带来的可能是写入前的旧状态：本地最近写过的会话以本地为准。
        const now = Date.now()
        const { starred, expired } = overlayStarred(serverStarred, starLocal, now, STAR_LOCAL_TTL)
        for (const id of expired) starLocal.delete(id)
        menuSnapshot = { at: now, workspaces: (ws && ws.items) || [], sessionPath, starred }
      } catch (e) {
        // 保留上一份快照：宁可列稍旧的工作区，也不要让「移动会话」整项消失。
      } finally {
        menuSnapshotLoading = null
      }
      return menuSnapshot
    })()
    return menuSnapshotLoading
  }
  const warmMenuSnapshot = () => {
    if (menuSnapshotLoading) return
    if (Date.now() - menuSnapshot.at < MENU_SNAPSHOT_TTL) return
    refreshMenuSnapshot().catch(() => {})
  }
  // 0.2.2-rc.3 起的 registry 对同 (target, id) 的重复注册**直接抛错**（rc.5 未变），
  // 所以本函数
  // 只能成功进入一次：一次性置位把这个入口变成幂等的（install 自身还有
  // sidebarMenuAugInstalled 兜底，插件卸载时 ctx.effect 会跑注销函数）。
  let dataMenusRegistered = false
  const registerDataMenus = (svc) => {
    if (dataMenusRegistered) return
    // 单条注册失败（例如旧实例还没注销导致的重复注册）不该拖垮其余菜单项：逐条兜住，
    // 失败的那条只是不出现。
    const registerOne = (make, label) => {
      try { ctx.effect(make, label) } catch (e) { /* 这一条不出现，其余照旧 */ }
    }
    // 官方会话项 order：pin 100 / rename 200 / fork 300 / 复制 ID 450 / 归档 600
    // （归档带 afterContent，渲染在同级 footer）。标记未读排最前；移动与删除
    // 同样走 afterContent，按「归档 → 移动 → 删除」的危险度递增顺序排在后面。
    registerOne(() => svc.register({
      id: 'dsm.mark-unread',
      target: 'session',
      order: 50,
      resolve: ({ sessionId }) => {
        const id = String(sessionId)
        const marked = dsmLoadManual().has(id)
        return [{
          id: 'toggle',
          label: marked ? '标记已读' : '标记未读',
          icon: { key: unreadMenuIconKey(marked) },
          run: () => { dsmToggleManual(id) },
        }]
      },
    }), 'dsm: mark unread menu')
    // 收藏：会话级状态开关，排主组末尾（复制 ID 450 / 在应用中打开 500 之后、
    // 归档 600 起的 footer 之前），不与「移动/删除」这类危险动作混排。
    const starMenuItem = (id, starred) => ({
      id: 'star',
      label: starMenuLabel(starred),
      icon: { key: starMenuIconKey(starred) },
      // 乐观更新 + 失败回滚，与设置面板 toggleStar 同一套契约。失败自己报，
      // 不依赖宿主的失败文案（菜单项文案已回滚成原值，不报就是静默失败）。
      run: async () => {
        // 以「用户看到的那一面」为准：宿主只在 observe 通知时重解析文案，快照在
        // 菜单开着的这几百毫秒里被刷新的话，重读值会与文案相反（点「收藏会话」
        // 却把收藏取消了）。resolve 时读到的 starred 才是菜单文案的来源。
        const next = !starred
        setStarSnapshot(id, next)
        try {
          await postJSON('/archived-sessions/star/set', { sessionId: id, starred: next })
          toast(next ? '已收藏' : '已取消收藏')
        } catch (e) {
          setStarSnapshot(id, !next)
          toast('收藏失败：' + String((e && e.message) || e))
        }
      },
    })
    // 同步 resolve 读快照里的布尔。唯一的例外是「快照从没拉成功过」：那时同步读会把
    // 已收藏的会话显示成「收藏会话」，点下去只落一次重复收藏 —— 这种冷启动等一次往返
    // 换准确文案（宿主给异步 resolve 的预算是 1 秒）。
    registerOne(() => svc.register({
      id: 'dsm.star',
      target: 'session',
      order: 550,
      resolve: ({ sessionId }) => {
        const id = String(sessionId)
        if (!menuSnapshot.at) {
          return refreshMenuSnapshot().then(() => [starMenuItem(id, menuSnapshot.starred.has(id))])
        }
        warmMenuSnapshot() // 过期时后台补齐，下一次打开就是真状态
        return [starMenuItem(id, menuSnapshot.starred.has(id))]
      },
    }), 'dsm: star session menu')
    registerOne(() => svc.register({
      id: 'dsm.move-session',
      target: 'session',
      order: 700,
      // 同步 resolve（不返回 Promise）：rc.3 对异步 resolve 有 1s 预算，超时算失败。
      resolve: ({ sessionId }) => {
        const id = String(sessionId)
        const disabled = (reason) => [{
          id: 'move',
          label: '移动会话',
          icon: { key: MENU_ICON_KEYS.move },
          afterContent: true,
          disabled: true,
          ...(reason ? { failureLabel: reason } : {}),
        }]
        const cap = dsmActionCapability('relocateSession') || dsmActionCapability('move')
        if (!cap || !cap.available) return disabled(cap && cap.reason)
        const snap = menuSnapshot
        // 快照还没就绪：同步返回 disabled，后台去拿；下一次打开菜单就是完整子菜单。
        if (!snap.workspaces.length) { warmMenuSnapshot(); return disabled() }
        // 过期但非空：先用手上这份（工作区很少变），后台刷新供下一次使用。
        if (Date.now() - snap.at >= MENU_SNAPSHOT_TTL) warmMenuSnapshot()
        const curPath = snap.sessionPath.get(id) || null
        return [{
          id: 'move',
          label: '移动会话',
          icon: { key: MENU_ICON_KEYS.move },
          afterContent: true,
          children: snap.workspaces.map((w) => {
            const name = w.title || pathName(w.path) || w.workspaceId
            const isCur = !!curPath && w.path === curPath
            return {
              id: 'ws:' + String(w.path),
              label: isCur ? name + '（当前）' : name,
              disabled: isCur,
              failureLabel: '移动失败',
              run: async () => {
                const r = await postActiveAware('/archived-sessions/move', { sessionId: id, targetPath: w.path, targetWorkspaceId: w.workspaceId })
                // 移动成功后会话归属变了：让下一次打开菜单重新取快照，否则「（当前）」
                // 仍标在旧工作区上。
                menuSnapshot = { ...menuSnapshot, at: 0 }
                // 会话被 DSH 打开时服务端只登记排队：磁盘与工作区分组都没动，
                // 绝不能报「已移动」（issue #18 的教训位）。
                if (r && r.queued) {
                  toast(r.notes && r.notes.length ? r.notes.join(' ') : '该会话仍被 DSH 占用，已排队待移动；释放后会自动完成。')
                  return
                }
                toast(r && r.already ? `已在「${name}」` : `已移到「${name}」`)
              },
            }
          }),
        }]
      },
    }), 'dsm: move session menu')
    registerOne(() => svc.register({
      id: 'dsm.delete-session',
      target: 'session',
      order: 800,
      resolve: ({ sessionId }) => [{
        id: 'delete',
        label: '删除会话',
        icon: { key: MENU_ICON_KEYS.delete },
        afterContent: true,
        danger: true,
        run: () => { openDeleteConfirm(String(sessionId)) },
      }],
    }), 'dsm: delete session menu')
    // 幂等标志放在全部注册之后：中途抛错（例如旧实例还没注销导致的重复注册）
    // 不该留下「半注册 + 已置位」的状态，那会让星标项彻底不出现。
    dataMenusRegistered = true
  }
  // 数据化菜单项默认没有图标，而官方项（置顶 / 重命名 / 分叉 / 复制 / 归档）都带前置 glyph。
  // 统一在这里一次性注册全部插件菜单图标，形状与老宿主 DOM 注入路径保持一致；
  // 无状态组件 + 单次 slots.inject 注册，打开菜单时零额外计算。
  const makeMenuIcon = (renderChildren, filled = false) => function DsmMenuIcon() {
    return (
      <svg
        width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
        fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      >
        {renderChildren()}
      </svg>
    )
  }
  const DsmStarOffIcon = makeMenuIcon(() => <path d={STAR_PATH} />, false)
  const DsmStarOnIcon = makeMenuIcon(() => <path d={STAR_PATH} />, true)
  const DsmMarkUnreadIcon = makeMenuIcon(() => (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
    </>
  ))
  const DsmMarkReadIcon = makeMenuIcon(() => (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M9 12.2l2 2 4-4" />
    </>
  ))
  const DsmMoveSessionIcon = makeMenuIcon(() => (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M12 11v4" />
      <path d="M10 13l2 2 2-2" />
    </>
  ))
  const DsmDeleteSessionIcon = makeMenuIcon(() => (
    <>
      <path d="M4 7h16" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" />
      <path d="M9 7V4h6v3" />
    </>
  ))
  const registerMenuIcons = () => {
    // 插件头部已声明 inject: ['slots']；宿主若真没有这个 keyed slot，菜单项只是少一个
    // 前置图标，文案与动作照常，不必也不能在注册期提前判断（inject 的回调是「声明
    // 活时才跑」，返回值证明不了图标是否出现）。
    try {
      ctx.effect(() => ctx.slots.inject('contextMenu.icon', function* () {
        yield ctx.slots.register({ name: 'contextMenu.icon', key: MENU_ICON_KEYS.starOff }, DsmStarOffIcon)
        yield ctx.slots.register({ name: 'contextMenu.icon', key: MENU_ICON_KEYS.starOn }, DsmStarOnIcon)
        yield ctx.slots.register({ name: 'contextMenu.icon', key: MENU_ICON_KEYS.markUnread }, DsmMarkUnreadIcon)
        yield ctx.slots.register({ name: 'contextMenu.icon', key: MENU_ICON_KEYS.markRead }, DsmMarkReadIcon)
        yield ctx.slots.register({ name: 'contextMenu.icon', key: MENU_ICON_KEYS.move }, DsmMoveSessionIcon)
        yield ctx.slots.register({ name: 'contextMenu.icon', key: MENU_ICON_KEYS.delete }, DsmDeleteSessionIcon)
      }), 'dsm: menu icons')
    } catch (e) { /* 无该插槽：降级为不带图标 */ }
  }
  const activateDataMenus = () => {
    const svc = contextMenuSvc()
    if (!svc || typeof svc.register !== 'function' || typeof ctx.effect !== 'function') return false
    try { registerDataMenus(svc) } catch (e) { return false }
    registerMenuIcons()
    // 预热门控：第一次打开 ⋯ 菜单就能直接拿到工作区子菜单，不必等一次往返。
    warmMenuSnapshot()
    dsmReportMenuMode('contextMenus')
    return true
  }

  const augmentMenu = (menuEl, info) => {
    // 老宿主（0.1.7–0.2.1）没有快照订阅：每次装菜单顺手预热，下次打开才是新状态。
    warmMenuSnapshot()
    if (menuEl.querySelector('[' + AUG + ']')) return
    const viewport = menuEl.querySelector('[role="presentation"]') || menuEl.firstElementChild
    if (!viewport) return
    const proto = menuEl.querySelector('[role="menuitem"]')
    if (!proto) return
    const protoWrap = proto.parentElement
    const protoCls = proto.className
    const protoWrapCls = protoWrap ? protoWrap.className : ''
    const ICON_MOVE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 11v4"/><path d="M10 13l2 2 2-2"/></svg>'
    const ICON_DEL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/><path d="M9 7V4h6v3"/></svg>'
    const ICON_UNREAD = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/></svg>'
    const ICON_STAR = (on) => '<svg width="16" height="16" viewBox="0 0 24 24" fill="' + (on ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + STAR_PATH + '"/></svg>'
    const mk = (label, svg, danger) => {
      const wrap = protoWrap ? protoWrap.cloneNode(false) : document.createElement('div')
      if (protoWrapCls) wrap.className = protoWrapCls
      // 供 dispose 时整段摘除（0.2.2 上若后来发现 contextMenus 可用，DOM 注入
      // 需要能干净退出，不能留下第二套菜单项）。
      wrap.setAttribute(AUG + '-wrap', '')
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.setAttribute('role', 'menuitem')
      btn.className = protoCls // same `.item` class DSH uses → identical layout/alignment
      const icon = document.createElement('span')
      icon.style.cssText = 'display:inline-flex;flex:none;width:16px;height:16px;align-items:center;justify-content:center;color:' + (danger ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-tertiary)')
      icon.innerHTML = svg
      const lab = document.createElement('span')
      lab.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
      lab.textContent = label
      btn.appendChild(icon)
      btn.appendChild(lab)
      if (danger) btn.style.color = 'var(--dsw-alias-state-error-primary)'
      btn.setAttribute(AUG, '')
      wrap.appendChild(btn)
      return { wrap, btn }
    }
    const starredNow = menuSnapshot.starred.has(String(info.id))
    const star = mk(starMenuLabel(starredNow), ICON_STAR(starredNow), false)
    const move = mk('移动会话', ICON_MOVE, false)
    const del = mk('删除会话', ICON_DEL, true)
    const mark = mk(dsmLoadManual().has(info.id) ? '标记已读' : '标记未读', ICON_UNREAD, false)
    if (starredNow && star.btn.firstChild) star.btn.firstChild.style.color = 'var(--dsw-alias-state-business-primary)'
    const moveCapability = dsmActionCapability('relocateSession') || dsmActionCapability('move')
    if (!moveCapability || !moveCapability.available) {
      move.btn.disabled = true
      move.btn.title = (moveCapability && moveCapability.reason) || '正在检查当前版本的移动能力'
    }
    if (mark.btn.firstChild) mark.btn.firstChild.style.color = 'var(--dsw-alias-state-business-primary)'
    const chev = document.createElement('span')
    chev.style.cssText = 'margin-left:auto;flex:none;color:var(--dsw-alias-label-tertiary);font-size:14px;line-height:1'
    chev.textContent = '›'
    move.btn.appendChild(chev)
    move.btn.addEventListener('mouseenter', () => {
      if (!document.querySelector('[data-dsm-sub]')) openMoveSubmenu(move.btn, info)
    })
    move.btn.addEventListener('mouseleave', () => {
      hoverTimer = setTimeout(() => closeMoveSubmenu(), 160)
    })
    move.btn.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault() })
    del.btn.addEventListener('click', (e) => {
      e.stopPropagation()
      e.preventDefault()
      closeMoveSubmenu()
      openDeleteConfirm(info.id)
    })
    mark.btn.addEventListener('click', (e) => {
      e.stopPropagation()
      e.preventDefault()
      closeMoveSubmenu()
      dsmToggleManual(info.id)
      closeMenu()
    })
    star.btn.addEventListener('click', (e) => {
      e.stopPropagation()
      e.preventDefault()
      const id = info.id
      // 用建这一行时的状态（文案就是照它写的）：菜单开着期间快照可能被刷新，
      // 重读值会与用户看到的「收藏 / 取消收藏」相反。
      const next = !starredNow
      closeMoveSubmenu()
      closeMenu()
      setStarSnapshot(id, next)
      postJSON('/archived-sessions/star/set', { sessionId: id, starred: next })
        .then(() => toast(next ? '已收藏' : '已取消收藏'))
        .catch((err) => {
          setStarSnapshot(id, !next)
          toast('收藏失败：' + String((err && err.message) || err))
        })
    })
    viewport.appendChild(move.wrap)
    viewport.appendChild(del.wrap)
    // 标记未读 goes to the very top of the menu (above DSH's native items).
    viewport.insertBefore(mark.wrap, viewport.firstElementChild)
    // 收藏紧跟「标记未读」：两者都是会话级状态开关，不该沉到 footer。
    viewport.insertBefore(star.wrap, mark.wrap.nextSibling)
    // DSH's portalled Menu clamped its position using the height it measured
    // before this shim injected rows, so the grown card can hang past the
    // viewport bottom and cover the sidebar foot. Reuse the host's own
    // placement by firing the resize event it listens for while open.
    window.dispatchEvent(new Event('resize'))
  }

  // 0.2.2+ 优先走官方数据注册。拿不到服务时按旧版 DOM 注入，并在服务稍后
  // 出现时切过去 —— 插件 apply 可能早于 contextMenus 注册完成。
  // 星标文案读同一份菜单快照：DOM 路径也要预热，否则老外壳上第一次打开 ⋯ 菜单，
  // 已收藏的会话会先显示成「收藏会话」。
  warmMenuSnapshot()
  if (activateDataMenus()) return
  dsmReportMenuMode('dom')

  const seen = new WeakSet()
  const obs = new MutationObserver(() => {
    if (sidebarAdapter.disabled) return
    const menus = document.querySelectorAll('body > [role="menu"]')
    menus.forEach((menuEl) => {
      if (seen.has(menuEl)) return
      const info = sessionInfoFromMenu(menuEl)
      if (!info) return // not a session menu (e.g. settings / header dropdown)
      seen.add(menuEl)
      try { augmentMenu(menuEl, info) } catch (e) { /* best-effort DOM shim */ }
    })
  })
  obs.observe(document.body, { childList: true, subtree: false })
  let switchTimer = null
  const disposeDomAug = () => {
    sidebarMenuAugInstalled = false
    try { obs.disconnect() } catch (e) {}
    if (switchTimer) { clearInterval(switchTimer); switchTimer = null }
    if (activeSubClose) { try { activeSubClose() } catch (e) {} activeSubClose = null }
    if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null }
    try { document.querySelectorAll('[' + AUG + '-wrap]').forEach((el) => el.remove()) } catch (e) {}
    try { document.querySelectorAll('[' + AUG + ']').forEach((el) => el.remove()) } catch (e) {}
  }
  let tries = 0
  switchTimer = setInterval(() => {
    if (activateDataMenus()) {
      if (switchTimer) { clearInterval(switchTimer); switchTimer = null }
      disposeDomAug()
      return
    }
    if (++tries >= 20) { if (switchTimer) { clearInterval(switchTimer); switchTimer = null } }
  }, 100)
  return disposeDomAug
}

// Left-side per-session status dot (DOM shim).
// DSH 的 StateDot 原样保留（缓冲圈 / 琥珀 / 绿 / 红都按官方口径），插件只补它
// 没有的那条语义：手动标记未读（蓝，localStorage 持久化，占同一个状态槽）。
// 另外：进入回收站的会话会整行隐藏（不出现在「未分组」里）。
function installSidebarStatusDots() {
  if (typeof document === 'undefined') return
  const DOT = 'data-dsm-dot'
  // issue #16：被插件隐藏的行打标记；展开计数的扣减统计靠它（数据层不可用时兜底）。
  const DSM_HIDDEN_ATTR = 'data-dsm-hidden'
  // 空分组：整组被我们藏起时打在**分组容器**上的标记（见 dsmSyncEmptyGroups）。
  const GROUP_UNIT_ATTR = 'data-dsm-group-hidden'
  // 展开按钮上的数据集：上游原文（基线）、上次写入值、口径版本、是否被我们藏起。
  const DSM_OVERFLOW_BASE = 'data-dsm-overflow-base'
  const DSM_OVERFLOW_WRITE = 'data-dsm-overflow-write'
  const DSM_OVERFLOW_VER = 'data-dsm-overflow-ver'
  const DSM_OVERFLOW_HIDDEN = 'data-dsm-overflow-hidden'
  // issue #27：展开按钮的隐藏改成 CSS 规则驱动。
  //
  // 3.7.10 用内联 `style.display='none'` 藏按钮，可按钮是原生 React 托管的节点：
  // 列表数据一变（标题同步 / 状态刷新 / 水位线调整）React 就重建它，内联样式
  // 连同 dataset 一起消失、原生旧计数文案回来，MutationObserver 再藏一次 ——
  // 用户看到的就是「展开其余 N 个会话」在显示与隐藏之间振荡。
  // 改成按 row-key 生成一条全局规则：节点被重建多少次，只要 key 相同就立刻
  // 命中，不再和 React 抢同一个 style 属性。
  let overflowHideStyle = null
  const overflowHiddenKeys = new Set()
  const flushOverflowHide = () => {
    if (!overflowHiddenKeys.size) {
      if (overflowHideStyle && overflowHideStyle.parentNode) overflowHideStyle.parentNode.removeChild(overflowHideStyle)
      overflowHideStyle = null
      return
    }
    if (!overflowHideStyle) {
      overflowHideStyle = document.createElement('style')
      overflowHideStyle.setAttribute('data-dsm-overflow-hide', '')
      document.head.appendChild(overflowHideStyle)
    }
    const selectors = [...overflowHiddenKeys].map((k) => '[data-row-key="overflow:' + String(k).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]')
    const css = selectors.join(',') + '{display:none!important}'
    if (overflowHideStyle.textContent !== css) overflowHideStyle.textContent = css
  }
  const setOverflowHidden = (btn, hidden) => {
    const key = (btn.getAttribute('data-row-key') || '').slice('overflow:'.length)
    if (key) {
      if (hidden) overflowHiddenKeys.add(key)
      else overflowHiddenKeys.delete(key)
    }
    if (hidden) {
      if (!btn.hasAttribute(DSM_OVERFLOW_HIDDEN)) btn.setAttribute(DSM_OVERFLOW_HIDDEN, '')
    } else if (btn.hasAttribute(DSM_OVERFLOW_HIDDEN)) {
      btn.removeAttribute(DSM_OVERFLOW_HIDDEN)
    }
    if (key) flushOverflowHide()
  }
  let overflowDebugged = false
  const debugOverflowOnce = (msg) => {
    if (overflowDebugged) return
    overflowDebugged = true
    try { console.debug('[dsh-sessions-manager] 展开计数：' + msg) } catch (e) { /* 控制台不可用 */ }
  }
  // 展开按钮的文案基线 / 上次写入值存在 dataset（而非 WeakMap）：HMR / 插件
  // 重装后新闭包里 WeakMap 是空的，会把「已扣减的文案」再当上游原文扣一次；
  // dataset 跟随节点存活，卸载时还能据此还原原文案。data-dsm-* 不在
  // MutationObserver 的 attributeFilter 里，不会自触发重绘。
  if (!document.querySelector('style[data-dsm=aug]')) {
    const s = document.createElement('style')
    s.dataset.dsm = 'aug'
    s.textContent = SIDEBAR_AUG_CSS
    document.head.appendChild(s)
  }
  const rowNode = (row) => sidebarAdapter.recognize(row).node
  const rowId = (row) => { const node = rowNode(row); return node ? node.id : null }
  let curActive = null
  const activeRowId = () => {
    const sel = document.querySelector('[role="treeitem"][aria-selected="true"]')
    return sel ? rowId(sel) : null
  }
  const manualUnread = dsmLoadManual()
  // v3.6.2 #2：原 WeakSet「首绘一次即终身免改」升级为 WeakMap 所有权记录
  // row → { id, text, authoritative }。权威标题**后到**时回填仍由我们持有文本的
  // 行；官方（重命名等）改写文本后所有权移交，绝不覆盖 DSH Core 的实时更新。
  const titleBaselines = new WeakMap()
  // paint 的派生缓存（墓碑集合 + 父会话子代理数），按 dsmStateVersion 失效。
  let derivedCache = { version: -1, purged: new Set(), kids: new Map() }
  // 空分组兜底：DSH 会把「日志已不在原处」的会话重新归到「未分组」组里（删
  // 除后最明显）。我们把行隐藏了，但空组标题会留下来——所以组内没有**可能
  // 出现**的会话时，把整个分组容器一起隐藏；重新出现时自动还原。
  //
  // 容器定位：各版本的顶层分组容器都没有稳定的 role/class —— `role="group"`
  // 从 0.1.7 到 0.2.1 只出现在**子分组**容器上（一个包着整段子分组的 div），
  // 顶层分组是无 role 的普通 div（`groupSection`）。所以以
  // `data-row-key="workspace:*"`（0.1.7 起稳定）为锚点，取它的父元素当容器：
  // 本组的会话行与展开按钮都是这个容器的子节点。
  //
  // 判定走数据层（与展开计数同一口径）：只有 group.sessions 里「非空白、且
  // 不在回收站/墓碑/被插件藏起来的空白行」的条数确实为 0 才藏。只看 DOM 会把
  // 「上游折叠后还没渲染出来的可见会话」误判成空组，连标题带展开按钮一起藏掉
  // ——那些会话就再也点不到了。
  //
  // 原 display 记在容器的 dataset 上（而不是 WeakMap）：还原路径无法遍历
  // WeakMap，dataset 让「谁被我们藏过、原来是什么」随时可查可还原。
  const setGroupHidden = (scope, hidden) => {
    if (hidden) {
      if (!scope.hasAttribute(GROUP_UNIT_ATTR)) {
        scope.dataset.dsmPrevDisplay = scope.style.display || ''
        scope.setAttribute(GROUP_UNIT_ATTR, '')
      }
      if (scope.style.display !== 'none') scope.style.display = 'none'
      return
    }
    if (!scope.hasAttribute(GROUP_UNIT_ATTR)) return
    const prev = scope.dataset.dsmPrevDisplay || ''
    if (scope.style.display !== prev) scope.style.display = prev
    scope.removeAttribute(GROUP_UNIT_ATTR)
    delete scope.dataset.dsmPrevDisplay
  }
  // 元素自身到 stopAt（不含）之间有没有被藏起来。只看我们自己的两处标记与
  // style.display：不碰 getComputedStyle（每帧调用的代价太高）。
  const isShownWithin = (el, stopAt) => {
    let node = el
    while (node && node !== stopAt) {
      if (node.style && node.style.display === 'none') return false
      if (node.hasAttribute && (node.hasAttribute(GROUP_UNIT_ATTR) || node.hasAttribute(DSM_HIDDEN_ATTR))) return false
      node = node.parentElement
    }
    return true
  }
  // issue #16 补丁：本组「会话行」的收集器。
  //
  // 原先各处一律按 `scope.children` 找会话行，隐含假设「上游把 `[role=treeitem]`
  // 直接放在分组容器下」。在 0.2.1-rc.2 的侧栏里这个假设不成立：上游把每个会话行
  // 包进一层 `<span class="_root_*">` 再放进 `groupSection`，于是 `children` 拿到
  // 的全是 SPAN（没有 role、没有 data-row-key）。
  //
  // 后果不是「少算几个数」，而是整段校准被短路：`rendered` 恒为空 → 命中
  // 「DOM 里没有会话行」的保护分支直接 return → 按钮上的 data-dsm-* 一个都不写、
  // 计数永远不校准。用户看到的就是「点了展开没反应」或数字与实际不符。
  //
  // 因此改为：先按直接子节点找；一个都没找到时，再向下找（wrapper），
  // 仍要求命中 `[role=treeitem][data-row-key^="session:"]`，且不跨越嵌套子分组。
  const groupSessionRows = (scope, btn) => {
    const out = []
    if (!scope || !scope.children) return out
    for (const el of scope.children) {
      if (el === btn || !el.getAttribute) continue
      const k = el.getAttribute('data-row-key') || ''
      if (el.getAttribute('role') === 'treeitem' && k.startsWith('session:')) out.push(el)
    }
    if (out.length) return out
    // wrapper 结构兜底：只在「直接子节点没有会话行」时启用，避免与上一种形态重复计数。
    let rows = null
    try {
      rows = scope.querySelectorAll('[role="treeitem"][data-row-key^="session:"]')
    } catch (e) { return out }
    for (const el of rows) {
      // 跳过属于嵌套子分组的行：它最近的分组容器不是本 scope。
      let owner = el.parentElement
      let ok = true
      while (owner && owner !== scope) {
        if (owner.getAttribute && owner.getAttribute('role') === 'group') { ok = false; break }
        owner = owner.parentElement
      }
      if (ok) out.push(el)
    }
    return out
  }
  // 分组容器定位：从工作区标题行向上找「无 role 的普通容器」（顶层分组的
  // groupSection）。上游可能把标题行包在 wrapper span 里，因此不能只取
  // parentElement —— 那会拿到 SPAN，使空分组判定整段失效。
  const groupContainerOf = (row) => {
    let el = row ? row.parentElement : null
    for (let depth = 0; el && depth < 4; depth++) {
      if (typeof el.getAttribute !== 'function') return null
      // role="group" 是子分组容器，role="tree" 是列表根，都不能当顶层组容器。
      if (!el.getAttribute('role')) return el
      el = el.parentElement
    }
    return null
  }
  function dsmSyncEmptyGroups(purgedNow, activeId) {
    let rows = null
    try { rows = document.querySelectorAll('[role="treeitem"][data-row-key^="workspace:"]') } catch (e) { return }
    if (!rows || !rows.length) return
    const purged = purgedNow instanceof Set ? purgedNow : new Set()
    // 被插件藏起来的 id 集合只在真的需要判定时建一次（绝大多数帧用不到）。
    // 3.8.1：空白行里**当前会话那一条不藏**（与上游 sessionVisible 同口径），
    // 所以它也不能进这份"会被扣掉"的集合——否则活会话数被扣成 0，整组消失。
    let hiddenIds = null
    const hiddenIdSet = () => {
      if (hiddenIds) return hiddenIds
      hiddenIds = new Set()
      if (dsmTrashIds) for (const id of dsmTrashIds) hiddenIds.add(id)
      for (const id of purged) hiddenIds.add(id)
      for (const [id, info] of dsmLineage.entries()) {
        if (!info || !info.empty) continue
        if (activeId && id === activeId) continue
        hiddenIds.add(id)
      }
      return hiddenIds
    }
    rows.forEach((row) => {
      try {
        // 容器必须是无 role 的普通元素（顶层分组）。子分组容器 role="group"
        // 里装的是整段子分组，不能当组容器用——拿它当容器会把整段子分组藏掉。
        // 上游把标题行包在 wrapper span 里时 parentElement 不是组容器，
        // 因此向上找到真正的 groupSection（见 groupContainerOf）。
        const scope = groupContainerOf(row)
        if (!scope || scope === document.body) return
        // 组内还有没被我们藏起来的会话行 → 绝不藏（也顺手还原）。
        // 行可能被上游包在 wrapper span 里（见 groupSessionRows 的说明），
        // 因此用收集器而不是直接遍历 scope.children。
        let rendered = 0
        for (const el of groupSessionRows(scope, row)) {
          if (el.hasAttribute(DSM_HIDDEN_ATTR)) continue
          rendered++
        }
        if (rendered > 0) { setGroupHidden(scope, false); return }
        // 容器里可能还挂着子分组（上游把嵌套工作区渲染在 role="group" 的
        // div 里）。只要还有子分组对用户可见，就绝不能藏父容器——那会把整
        // 段子分组一起带走。
        for (const nested of scope.querySelectorAll('[data-row-key^="workspace:"]')) {
          if (nested === row) continue
          if (!isShownWithin(nested, scope)) continue
          setGroupHidden(scope, false)
          return
        }
        // 渲染行全被我们藏了（或一行都没渲染）：只有数据层能证明「真空」才藏。
        // 拿不到 group.sessions / 数组为空 = 不知道 → 按非空处理，保持显示。
        const group = sidebarAdapter.recognizeGroupQuiet(row)
        const sessions = group && Array.isArray(group.sessions) ? group.sessions : null
        // 当前会话就在本组时绝不藏（见 shouldHideEmptyGroup）：上游只渲染「当前会话」
        // 那一条 blank 行，插件又把 blank 行一律隐藏，于是组内可见数为 0；
        // 若照旧按 aliveSessionCount 判空，会把用户正在用的工作区连标题和「+」一起藏掉。
        setGroupHidden(scope, shouldHideEmptyGroup(
          aliveSessionCount(sessions, hiddenIdSet()),
          group !== null && group.containsCurrent === true,
        ))
      } catch (e) { /* 单组失败不影响其它组 */ }
    })
  }
  // issue #16：「展开其余 N 个会话」的 N 是上游按数据层算的（0.2.0-rc.2 叫
  // collapsedSessionRows，0.2.1-rc.2 改叫 watermarkRows），它看不到插件用
  // display:none 藏起来的回收站/空白行，于是 N 虚高；点开只是把更多已隐藏行
  // 塞进 DOM，画面不动，很像「会话丢了」。
  //
  // 只改**文案与显隐**，不碰上游的展开状态机（watermark / 点击行为），也不改
  // 任何行自身的可见性判定。
  //
  // 口径（F1）：上游 N 是「水位线之外未渲染的行数」，和「整组被插件藏起来的
  // 行数」不重叠，相减会重复扣减、点开一次就翻负，把仍有可见行的按钮藏掉
  // （上游只有这一个展开入口 → 会话不可达）。这里改用
  //   还能出现几行 = 本组可见总数（非 blank、且不会被插件藏）- 已渲染可见行数
  // 空白行两边都排除（F2）：上游 watermarkRows 里 `if (session.blank) return true`
  // —— 空白行永远保留、从不计入 N；插件这层同样排除空白行，唯一例外是当前会话
  // 那一条（3.8.1，与上游 sessionVisible 同口径）。
  //
  // 数据层拿不到 group.sessions 时**什么都不改**（F6）：DOM 兜底在数学上不成立，
  // 写一个看起来合理却会算错的数比不改更糟。
  const OVERFLOW_SIGS = new WeakMap()
  // 签名只看「便宜且能反映变化」的量：本组已渲染可见会话行（数量 + 首尾 id）、
  // 按钮自身文案与显隐、三个集合的大小。流式输出时 paint 每帧都跑，但侧栏结构
  // 绝大多数帧没变 —— 命中签名就直接跳过 fiber 走链（F4）。
  const overflowSignature = (scope, btn, purgedNow) => {
    let n = 0
    let firstKey = ''
    let lastKey = ''
    for (const el of groupSessionRows(scope, btn)) {
      if (el.hasAttribute(DSM_HIDDEN_ATTR)) continue
      n++
      const k = el.getAttribute('data-row-key') || ''
      if (!firstKey) firstKey = k
      lastKey = k
    }
    return n + '|' + firstKey + '|' + lastKey + '|' + (btn.textContent || '') + '|' + (btn.style.display || '') +
      '|' + (dsmTrashIds ? dsmTrashIds.size : -1) + '|' + purgedNow.size + '|' + dsmLineage.size
  }
  function dsmSyncOverflowLabels(purgedNow, activeId) {
    let buttons = null
    try { buttons = document.querySelectorAll('[data-row-key^="overflow:"]') } catch (e) { return }
    if (!buttons || !buttons.length) return
    try {
      buttons.forEach((btn) => {
        // 工作区标题行与本组的会话行同属一个 groupSection（上游 renderGroup 的
        // 直接子节点；子分组在另一个 role=group 容器里）→ 只按直接子节点找，
        // 不再做全文档属性前缀扫描。
        const scope = btn.parentElement
        if (!scope || !scope.children) return
        const sig = overflowSignature(scope, btn, purgedNow)
        if (OVERFLOW_SIGS.get(btn) === sig) return
        const key = (btn.getAttribute('data-row-key') || '').slice('overflow:'.length)
        // 工作区标题行：先按直接子节点找；上游 0.2.1-rc.2 把它也包进 wrapper 时
        // 再向下找一层（与 groupSessionRows 同一套兜底思路）。
        const wsKey = 'workspace:' + key
        let wsRow = null
        for (const el of scope.children) {
          if (el.getAttribute && el.getAttribute('data-row-key') === wsKey) { wsRow = el; break }
        }
        if (!wsRow) {
          try {
            wsRow = scope.querySelector('[data-row-key="' + wsKey.replace(/"/g, '\\"') + '"]')
          } catch (e) { wsRow = null }
        }
        const group = wsRow ? sidebarAdapter.recognizeGroupQuiet(wsRow) : null
        const nodes = group && Array.isArray(group.sessions) ? group.sessions : null
        if (!nodes) {
          // 数据层不可用：还原成上游原文案并放开按钮，绝不猜数字。
          restoreOverflowButton(btn)
          OVERFLOW_SIGS.set(btn, overflowSignature(scope, btn, purgedNow))
          return
        }
        // 分组折叠时上游把 `sessions` 收回成空数组（`expanded ? [...].map(...) : []`），
        // 所以「空数组」不等于「这组没有会话」。若照旧走下面的空集保护，折叠态的
        // 分组永远不会被校准 —— 而展开按钮本身就只在折叠态出现，等于整段逻辑永久失效。
        //
        // 上游同时给了 `sessionCount`（= 组内会话总数，与展开状态无关），用它来判定：
        // 到底是真的没会话，还是只是还没展开。注意 `sessionCount` 已过上游的
        // `sessionVisible` 过滤（排除 archived 与空白会话），但仍可能包含本插件
        // 软删到回收站、尚未从会话列表摘掉的条目 —— 所以算可见数时要再扣一次。
        const groupCount = group && typeof group.sessionCount === 'number' ? group.sessionCount : null
        const collapsed = !nodes.length && groupCount != null && groupCount > 0
        // 本组「上游会列出、且不会被插件藏起来」的会话集合。
        // 空白行按上游口径排除（watermarkRows 里 `if (session.blank) return true`）；
        // 另外排除插件自己会藏掉的空白行——当前会话那一条不藏（与上游同口径），
        // 所以要单独放行，否则本组可见集会算成空、按钮永远不校准。
        const ids = new Set()
        for (const node of (nodes && nodes.length ? nodes : [])) {
          if (!node || node.blank) continue
          const id = node.id != null ? String(node.id) : ''
          if (!id) continue
          if ((dsmTrashIds && dsmTrashIds.has(id)) || purgedNow.has(id)) continue
          const li = dsmLineage.get(id)
          if (li && li.empty && id !== activeId) continue
          ids.add(id)
        }
        // 已渲染进 DOM 的可见行：本组会话行里不在隐藏标记中的那些。
        // 用 `data-dsm-hidden` 而非 style.display 判定——上游折叠父级时行自身
        // 的 display 仍是空串，按 style 判会把看不见的行算成已渲染。
        const rendered = []
        for (const el of groupSessionRows(scope, btn)) {
          const k = el.getAttribute('data-row-key') || ''
          rendered.push({ id: k.slice('session:'.length), pluginHidden: el.hasAttribute(DSM_HIDDEN_ATTR) })
        }
        // 空集/口径不匹配的保护：数据层说「一条都没有」但 DOM 里明明有会话行，
        // 说明 group.sessions 的语义变了（懒加载、上游又换了过滤条件）。此时按
        // 未知处理，绝不能算出 0 把按钮藏掉 —— 那是把可见会话变成不可达。
        // 折叠态（collapsed）不算「空集」：那是上游把 sessions 收回的正常表现，
        // 继续走下面的计数分支，否则展开按钮永远得不到校准。
        if (!nodes.length && !collapsed) {
          restoreOverflowButton(btn)
          OVERFLOW_SIGS.set(btn, overflowSignature(scope, btn, purgedNow))
          return
        }
        if (!ids.size && rendered.length) {
          restoreOverflowButton(btn)
          OVERFLOW_SIGS.set(btn, overflowSignature(scope, btn, purgedNow))
          return
        }
        // 折叠态：上游把 `group.sessions` 收回成空数组，而展开按钮正是这时候
        // 出现的 —— 也就是说「数据层拿不到成员」和「按钮需要校准」同时发生，
        // 旧实现于是在这里直接 return，展开计数永远得不到校准（issue #16 的
        // 「点开没反应 / 数字不动」就是这么来的）。
        //
        // 折叠时不再依赖成员 id，改用两条与展开状态无关的信息：
        //   1) `group.sessionCount` —— 组内会话总数（上游按工作区统计）；
        //   2) `dsmTrashCountByCwd` —— host 下发的「本工作区回收站条数」。
        // 两者相减即为展开后实际会出现的行数；折叠时 DOM 里没有会话行，
        // 已渲染可见数按 0 计。
        if (collapsed) {
          const wsCwd = group && typeof group.cwd === 'string' ? group.cwd : null
          const trashInGroup = wsCwd != null && dsmTrashCountByCwd ? (dsmTrashCountByCwd.get(wsCwd) || 0) : null
          const visibleTotal = collapsedVisibleTotal(groupCount, trashInGroup)
          if (visibleTotal == null) {
            // 老 host / 拿不到 cwd：不猜数字，保持上游原文案。
            restoreOverflowButton(btn)
            OVERFLOW_SIGS.set(btn, overflowSignature(scope, btn, purgedNow))
            return
          }
          const more = remainingRows(visibleTotal, 0)
          applyOverflowPlan(btn, more, '折叠 总数 ' + groupCount + ' / 回收站 ' + trashInGroup)
          OVERFLOW_SIGS.set(btn, overflowSignature(scope, btn, purgedNow))
          return
        }
        const renderedVisible = countRenderedVisible(rendered, ids)
        const more = remainingRows(ids.size, renderedVisible)
        applyOverflowPlan(btn, more, '可见 ' + ids.size + ' / 已渲染 ' + renderedVisible)
        OVERFLOW_SIGS.set(btn, overflowSignature(scope, btn, purgedNow))
      })
    } catch (e) {
      // 非关键路径：失败就保持上游原样，不影响本次 paint 的其它注入（F5）。
      try { console.debug('[dsh-sessions-manager] 展开计数校准跳过：' + (e && e.message)) } catch (e2) {}
    }
  }
  // 把计划落到按钮上：文案基线 / 上次写入值 / 口径版本都记在 dataset
  // （F8：跨版本残留的旧基线不会延续到下个版本），HMR 重装后也不会二次处理。
  function applyOverflowPlan(btn, more, detail) {
    const raw = btn.textContent || ''
    const ver = String(SIDEBAR_ADAPTER_VERSION)
    const fresh = btn.getAttribute(DSM_OVERFLOW_VER) === ver
    const last = fresh ? btn.getAttribute(DSM_OVERFLOW_WRITE) : null
    let baseline = fresh ? btn.getAttribute(DSM_OVERFLOW_BASE) : null
    // 首次见到，或上游重渲染换了文案（含点击展开后的新 N）→ 以当前文案为新基准。
    if (baseline == null || raw !== last) baseline = raw
    btn.setAttribute(DSM_OVERFLOW_BASE, baseline)
    btn.setAttribute(DSM_OVERFLOW_VER, ver)
    // F3：上游 N 藏在基线文案里。若我们算出的「还能出现几行」反而比上游 N 大，
    // 说明数据层与 DOM 的口径已经不一致（上游改了 group.sessions 的过滤语义、
    // 或将来插件改用官方归档 API）——收敛回上游 N 并留一条 debug，把「静默
    // 失效」变成可观测。注意必须用**基线**里的 N：当前文案可能是我们写过的值。
    const bm = baseline.match(/(\d[\d,]*)/)
    const upstream = bm ? Number(bm[1].replace(/,/g, '')) : null
    if (more != null && upstream != null && upstream > 0 && more > upstream) {
      more = upstream
      debugOverflowOnce((detail || '') + '，超过上游计数 ' + upstream + '，已按上游计数收敛')
    }
    const plan = overflowPlan(baseline, more)
    if (plan.hide) {
      setOverflowHidden(btn, true)
      btn.setAttribute(DSM_OVERFLOW_WRITE, baseline)
      return
    }
    setOverflowHidden(btn, false)
    if (plan.changed) {
      // 同值不写：写入会触发 characterData 观察 → 重绘，必须保持幂等。
      if (btn.textContent !== plan.text) btn.textContent = plan.text
      btn.setAttribute(DSM_OVERFLOW_WRITE, plan.text)
    } else {
      if (btn.textContent !== baseline) btn.textContent = baseline
      btn.setAttribute(DSM_OVERFLOW_WRITE, baseline)
    }
  }
  function restoreOverflowButton(btn) {
    const verbatim = btn.getAttribute(DSM_OVERFLOW_BASE)
    if (verbatim != null && btn.textContent !== verbatim) btn.textContent = verbatim
    setOverflowHidden(btn, false)
  }
  const paint = () => {
    if (sidebarAdapter.disabled) return
    // Recompute the active session on every paint so the active row is never
    // shown from a stale `curActive` (the click that changes aria-selected
    // mutates the DOM and triggers paint immediately, before the tick()
    // would have run — without this, the clicked session flashed green).
    const activeId = activeRowId()
    // Clicking into a manually-marked session auto-clears the manual unread
    // flag (it becomes read on open) — only on the active transition, so a
    // flag set while already viewing it isn't wiped until you re-enter it.
    if (activeId !== curActive && activeId && manualUnread.has(activeId)) {
      manualUnread.delete(activeId)
      dsmSaveManual()
    }
    curActive = activeId
    // 每次 paint 只聚合一次：父会话 id → 绑定子会话数 / 构成（O(n)，避免每行重算）。
    // 再进一步：这两份派生集合只随权威数据变化，版本号没动就整份复用——
    // 流式输出期间 paint 会被反复触发，而侧栏数据一个字都没变。
    if (derivedCache.version !== dsmStateVersion) {
      const purged = dsmLoadPurged()
      derivedCache = {
        version: dsmStateVersion, purged,
        kids: deriveKidsByParent(dsmLineage, dsmTrashIds, purged),
        kinds: deriveKidsKindByParent(dsmLineage, dsmTrashIds, purged),
      }
    }
    const purgedNow = derivedCache.purged
    const kidsByParent = derivedCache.kids
    const kidsKindByParent = derivedCache.kinds
    const rows = document.querySelectorAll('[role="treeitem"]')
    // 兜底清理：父行被 React 移除 / 复用后残留的子代理容器立刻摘掉，
    // 避免孤儿容器越堆越多。
    document.querySelectorAll('[data-dsm-subs]').forEach((box) => {
      const pid = box.getAttribute('data-dsm-subs')
      const prev = box.previousElementSibling
      if (!prev || rowId(prev) !== pid) box.remove()
    })
    rows.forEach((row) => {
      const id = rowId(row)
      if (!id) return
      // Trashed sessions belong in 回收站, not the sidebar (DSH would group
      // them under "未分组"). Hide the row entirely and skip its dot. So do
      // hard-purged sessions — they're gone for good and must never resurface
      // (otherwise DSH re-renders the orphan under a "未分组" group).
      const purged = purgedNow
      if ((dsmTrashIds && dsmTrashIds.has(id)) || purged.has(id)) {
        if (row.style.display !== 'none') row.style.display = 'none'
        // issue #16：标记「这一行是插件隐藏的」，供展开计数扣减使用（数据层
        // 拿不到 group.sessions 时也能按 DOM 兜底统计）。属性不进 observer 的
        // attributeFilter，不会自触发重绘。
        if (row.getAttribute(DSM_HIDDEN_ATTR) !== 'trash') row.setAttribute(DSM_HIDDEN_ATTR, 'trash')
        const d = row.querySelector('[' + DOT + ']'); if (d) d.remove()
        dsmDropSubList(row, id)
        return
      }
      // ---- 血缘分层披露（issue #6）--------------------------------------
      // 优先级：回收站/墓碑隐藏 > 空白行隐藏（当前会话除外） > 原生显示。
      // 子代理行按 DSH 设计不进侧栏（ui-subagent README 明文）；万一上游
      // 改回渲染，这里只做缩进视觉、绝不隐藏——侧栏没有展开入口，藏了
      // 就再也找不回来。
      // 空白行仍要藏，但**当前会话除外**（3.8.1）：上游 sessionVisible() 只过滤
      // `blank && id !== current`，而服务端对没有投影缓存记录的冷会话按
      // `blank ?? false` 处理——也就是「不知道」会被当成非空渲染出来。插件这层
      // 规则覆盖的正是这批会话；把当前会话一起藏掉则是 issue #21「整组消失」
      // 的另一半（用户刚点「新建」的那条对话看不见）。两边口径对齐后，
      // 「藏哪些行」与「计数扣哪些行」才是同一份事实。
      const li = dsmLineage.get(id)
      const isSub = isBoundChildInfo(li)
      const isEmpty = !!(li && li.empty)
      // React 会复用行 DOM：每次先按当前 id 重置血缘视觉，再按需加回。
      // classList 的 add/remove 对已处于目标状态的行是无操作（不触发
      // MutationObserver），徽标节点只允许「缺失才创建」。
      row.classList.remove('dsm-row-sub')
      // 选中行标记：徽标/标签的「选中才显示」靠它驱动（CSS 侧）。
      // toggle 同值时不动 DOM 属性，不会触发 MutationObserver。
      row.classList.toggle('dsm-row-active', id === activeId)
      row.style.removeProperty('--dsm-indent')
      let hideLineage = false
      if (li && isSub) {
        row.classList.add('dsm-row-sub')
        const depth = Math.max(0, (li.delegationDepth || 1) - 1)
        if (depth > 0) row.style.setProperty('--dsm-indent', String(depth * 10) + 'px')
      } else if (li && isEmpty && id !== activeId) {
        hideLineage = true
      }
      if (hideLineage) {
        if (row.style.display !== 'none') row.style.display = 'none'
        if (row.getAttribute(DSM_HIDDEN_ATTR) !== 'empty') row.setAttribute(DSM_HIDDEN_ATTR, 'empty')
        const d = row.querySelector('[' + DOT + ']'); if (d) d.remove()
        dsmDropSubList(row, id)
        return
      }
      if (row.style.display === 'none') row.style.display = ''
      // 行重新可见（已从回收站恢复 / 空白状态消失 / 成为当前会话）：摘掉隐藏
      // 标记，展开计数立刻把这一条还回「可展开」的数量里。
      if (row.hasAttribute(DSM_HIDDEN_ATTR)) row.removeAttribute(DSM_HIDDEN_ATTR)
      if (!isEmpty && li && li.parentSession && !isBoundChildInfo(li)) {
        // fork 分支行：绿「⑂ 分支」chip，点击滚动并高亮父会话行。
        // v3.6.2 #3：chip 每次 paint 幂等同步（存在才不建，但 tooltip/父 id
        // 随最新权威数据刷新）——旧实现「创建即定格」，父标题后到时 tooltip
        // 永远停在降级文案；点击改读 dataset，React 复用行 DOM 也不会切错父。
        const parentTitle = dsmAuthoritativeTitles.get(li.parentSession)
        const tip = parentTitle ? '分支于：' + parentTitle : '分支会话（点击查看来源会话）'
        let fork = row.querySelector('[data-dsm-tag="fork"]')
        if (!fork) {
          fork = document.createElement('button')
          fork.type = 'button'
          fork.dataset.dsmTag = 'fork'
          fork.className = 'dsm-tag dsm-tag-fork'
          fork.textContent = '⑂ 分支'
          fork.addEventListener('click', (e) => {
            e.stopPropagation(); e.preventDefault()
            const target = e.currentTarget.dataset.dsmForkParent || ''
            const rows = document.querySelectorAll('[role="treeitem"]')
            for (const other of rows) {
              if (rowId(other) === target) {
                other.scrollIntoView({ block: 'center', behavior: 'smooth' })
                other.classList.add('dsm-row-flash')
                setTimeout(() => other.classList.remove('dsm-row-flash'), 1200)
                break
              }
            }
          })
          row.appendChild(fork)
        }
        if (fork.dataset.dsmForkParent !== li.parentSession) fork.dataset.dsmForkParent = String(li.parentSession)
        if (fork.title !== tip) { fork.title = tip; fork.setAttribute('aria-label', tip) }
      } else {
        const staleFork = row.querySelector('[data-dsm-tag="fork"]')
        if (staleFork) staleFork.remove()
      }
      if (!isEmpty && !isSub) {
        const kids = kidsByParent.get(id)
        const existingKids = row.querySelector('[data-dsm-kids]')
        const open = dsmSubsOpen.has(id)
        // 徽标 DOM 随血缘常驻，显隐交给 CSS（选中 / 悬停 / 键盘聚焦）。已
        // 展开的父行加 dsm-row-open 让徽标常驻可见——否则切走之后就再也
        // 收不回来了。隐藏状态不占位：标题拿全宽，悬停才让位给徽标。
        row.classList.toggle('dsm-row-open', open)
        if (kids) {
          // issue #32：pill 里只留 caret + 数字。caret 是独立元素、靠 class 旋转，
          // 不再把 ▸/▾ 拼进文本——那样每次开合都要重写文本节点，既触发 observer
          // 又只能瞬跳。数字与 caret 都是我们自己的子节点，取 lastElementChild
          // 即可，不必每帧 querySelector。
          let badge = existingKids
          if (!badge) {
            badge = document.createElement('button')
            badge.type = 'button'
            badge.dataset.dsmKids = ''
            badge.className = 'dsm-kids-badge'
            const caret = document.createElement('span')
            caret.className = 'dsm-kids-caret'
            caret.setAttribute('aria-hidden', 'true')
            badge.appendChild(caret)
            badge.appendChild(document.createElement('span'))
            badge.lastElementChild.className = 'dsm-kids-n'
            badge.addEventListener('click', (e) => {
              e.stopPropagation(); e.preventDefault()
              dsmToggleSubs(badge)
            })
            row.appendChild(badge)
          }
          // 结构自愈：热更新残留的旧格式徽标（纯文本「▾ 9 子代理」、没有子元素）
          // 会让 lastElementChild 落空，数字永远写不进去。缺结构就补一次。
          if (!badge.lastElementChild || !badge.lastElementChild.classList.contains('dsm-kids-n')) {
            badge.textContent = ''
            const caret = document.createElement('span')
            caret.className = 'dsm-kids-caret'
            caret.setAttribute('aria-hidden', 'true')
            const num = document.createElement('span')
            num.className = 'dsm-kids-n'
            badge.appendChild(caret)
            badge.appendChild(num)
          }
          // 父会话 id 存 dataset、每次 paint 刷新：React 复用行 DOM 时旧闭包
          // 里的 id 可能已过期，点击时读 dataset 才不会切错父会话。
          if (badge.dataset.dsmParentId !== id) badge.dataset.dsmParentId = id
          // 同值赋值会替换文本节点、触发 observer——只在变化时写。
          const numEl = badge.lastElementChild
          const text = String(kids)
          if (numEl.textContent !== text) numEl.textContent = text
          badge.classList.toggle('dsm-open', open)
          const label = kidsBadgeA11y(kids, open, kidsKindByParent.get(id) || 'subagent')
          if (badge.getAttribute('aria-label') !== label) {
            badge.setAttribute('aria-label', label)
            badge.title = label
          }
          if (badge.getAttribute('aria-expanded') !== String(open)) badge.setAttribute('aria-expanded', String(open))
          if (open) dsmSyncSubList(row, id)
          else dsmDropSubList(row, id)
        } else {
          // 没有子代理：徽标与可能残留的子代理容器一并摘掉。
          if (existingKids) existingKids.remove()
          dsmDropSubList(row, id)
        }
      } else {
        row.classList.remove('dsm-row-open')
        const staleKids = row.querySelector('[data-dsm-kids]')
        if (staleKids) staleKids.remove()
      }
      // DSH's cold list baseline can expose a stale header title until the
      // Session is opened. Paint the latest log-folded title from the host
      // authority without materializing the Session or changing its log.
      const authoritativeTitle = dsmAuthoritativeTitles.get(id)
      {
        const base = titleBaselines.get(row)
        // 零成本快路径：已定型且权威没更新 → 不查 DOM 不比较。
        if (!base || base.id !== id || (authoritativeTitle && authoritativeTitle !== base.authoritative)) {
          const node = rowNode(row) || {}
          const expected = new Set([node.title, node.displayTitle, node.name].filter((value) => typeof value === 'string'))
          const spans = [...row.children].filter((el) => el.tagName === 'SPAN' && !el.querySelector('[data-state]') && (el.textContent || '').trim())
          let titleEl = null
          if (base && base.id === id) {
            // 回填路径：只认我们上次写入/记录的那段文本，绝不猜别的 span。
            titleEl = spans.find((el) => (el.textContent || '') === base.text) || spans.find((el) => expected.has((el.textContent || '').trim())) || null
          } else {
            titleEl = spans.find((el) => expected.has((el.textContent || '').trim())) || spans[0] || null
          }
          if (titleEl) {
            const d = titleBackfillDecision({
              rendered: titleEl.textContent || '',
              baseline: base && base.id === id ? { text: base.text, authoritative: base.authoritative } : null,
              authoritative: authoritativeTitle || '',
            })
            if (d) {
              if (d.changed && titleEl.textContent !== d.text) titleEl.textContent = d.text
              titleBaselines.set(row, { id, text: d.nextBaseline.text, authoritative: d.nextBaseline.authoritative })
            }
          }
        }
      }
      // DSH 的状态点原样交回；只有手动标记未读时，插件用蓝点占住同一个状态槽。
      const sd = row.querySelector('[data-state]')
      const own = row.querySelector('[' + DOT + ']')
      if (manualUnread.has(id)) {
        if (sd && sd.style.display !== 'none') sd.style.display = 'none'
        if (!own) {
          const dot = document.createElement('span')
          dot.setAttribute(DOT, '')
          dot.className = 'dsm-dot dsm-dot-manual'
          dot.title = '已手动标记未读（点击取消）'
          dot.setAttribute('aria-label', dot.title)
          if (!row.hasAttribute('data-dsm-pos')) {
            if (getComputedStyle(row).position === 'static') row.style.position = 'relative'
            row.setAttribute('data-dsm-pos', '')
          }
          dot.addEventListener('click', (e) => {
            e.stopPropagation(); e.preventDefault()
            dsmToggleManual(id)
          })
          row.insertBefore(dot, row.firstChild)
        }
      } else {
        if (own) own.remove()
        // 只在确实被我们藏过时才恢复：每帧重写 style 会命中 MutationObserver 自己的
        // attributeFilter('style')，导致每帧重绘一次。
        if (sd && sd.style.display === 'none') sd.style.display = ''
      }
    })
    dsmSyncEmptyGroups(purgedNow, activeId)
    // issue #16：等隐藏标记落定后再校准展开计数（数据层优先，DOM 标记兜底）。
    dsmSyncOverflowLabels(purgedNow, activeId)
  }
  dsmRepaintDots = paint
  const paintToast = (msg, kind) => {
    const t = document.createElement('div')
    t.className = 'dsm-toast' + (kind === 'err' ? ' dsm-toast-err' : '')
    t.textContent = msg
    t.setAttribute('role', 'status')
    t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:80%;padding:8px 14px;border-radius:8px;background:#2C2C2A;color:#F1EFE8;font-size:12px;line-height:1.5;z-index:9999;cursor:pointer'
    t.addEventListener('click', () => t.remove())
    document.body.appendChild(t)
    // T2：排队结果文案动辄几十字，固定 4200ms 读不完（3.6.0 已为面板 toast 立过
    // toastDurationFor，这里把侧栏通道并进来）。
    setTimeout(() => t.remove(), toastDurationFor(msg, kind))
  }
  dsmNotifySink = paintToast
  // ---- 侧栏就地展开子代理（issue #6）------------------------------------
  // DSH 按设计不渲染子代理行（ui-subagent 明文 "omitted from the ordinary
  // sidebar"），所以插件自己把它们在父行下方补渲染出来：点击徽标就地展开，
  // 不需要跳转到任何别处。数据来自 lineage-tree（官方 header 血缘 + live
  // 标记），带短期缓存；删除后整表失效重取。
  const DSM_KEY_SUBS = 'dsm-subs-open-v1'
  const dsmSubsOpen = new Set()
  try { for (const id of JSON.parse(localStorage.getItem(DSM_KEY_SUBS) || '[]')) if (typeof id === 'string') dsmSubsOpen.add(id) } catch (e) {}
  const dsmSaveSubsOpen = () => { try { localStorage.setItem(DSM_KEY_SUBS, JSON.stringify([...dsmSubsOpen])) } catch (e) {} }
  const dsmSubTrees = new Map()
  const SUB_TTL_MS = 15000
  // issue #32：标题自愈的重取预算。预热完成钩子只在「忙→闲」跳变时触发，但
  // lineage-tree 每次未命中又会重新入队预热——没有上限的话，一个永远取不到
  // 标题的会话会把「重取 → 预热 → 再重取」转成死循环。用完即落终态（未命名），
  // 收起再展开会连同缓存一起清掉，等于把重试权交回用户。
  const dsmSubWarmTries = new Map()
  const SUB_WARM_MAX_TRIES = 3
  async function dsmFetchSubTree(pid, force = false) {
    const cached = dsmSubTrees.get(pid)
    if (!force && cached && Date.now() - cached.ts < SUB_TTL_MS) return cached
    dsmSubTrees.set(pid, { ts: Date.now(), status: 'loading', nodes: (cached && cached.nodes) || [] })
    try {
      const r = await postJSON('/archived-sessions/lineage-tree', { sessionId: pid })
      const nodes = (r && r.nodes) || []
      dsmSubTrees.set(pid, { ts: Date.now(), status: 'ready', nodes })
      // 冷标题：立刻拉一次轻量 authority 路由，把 warmPending 点亮。否则要等
      // 空闲节拍（最长 32s）才知道后台在预热，自愈整体被拖到一分钟开外。
      if (subTreeHasColdTitle(nodes) && (dsmSubWarmTries.get(pid) || 0) < SUB_WARM_MAX_TRIES) dsmLoadTrashIds()
    } catch (e) {
      dsmSubTrees.set(pid, { ts: Date.now(), status: 'error', nodes: [], error: String((e && e.message) || e) })
    }
    if (dsmRepaintDots) dsmRepaintDots()
    return dsmSubTrees.get(pid)
  }
  // 预热落定 = 标题已经可读，这里把仍展开着的冷子树重取一次。复用现成钩子，
  // 不新增任何定时器或轮询；后台标签页直接跳过。
  const dsmOffSubWarmDone = dsmOnWarmDone(() => {
    if (typeof document !== 'undefined' && document.hidden) return
    for (const pid of dsmSubsOpen) {
      const rec = dsmSubTrees.get(pid)
      if (!rec || !subTreeHasColdTitle(rec.nodes)) continue
      const tries = dsmSubWarmTries.get(pid) || 0
      if (tries >= SUB_WARM_MAX_TRIES) continue
      dsmSubWarmTries.set(pid, tries + 1)
      dsmFetchSubTree(pid, true)
    }
  })
  async function dsmSubAction(sid, kind) {
    try {
      await postJSON('/archived-sessions/delete', { sessionId: sid })
      if (kind === 'purge') {
        await postJSON('/archived-sessions/trash/purge', { sessionId: sid })
        dsmMarkPurged([sid])
        paintToast('已彻底删除该子会话')
      } else {
        paintToast('已移入回收站')
      }
      // 乐观剔除：服务端重取是异步的（且 DSH 的内存会话列表可能还挂着刚删掉
      // 的子代理），先把这个 id 从所有已缓存的树里摘掉，立刻重绘，不等网络。
      dsmDropSubagentFromTrees(sid)
      // 后台重取：loading 期间沿用上一步的乐观结果（dsmFetchSubTree 保留旧
      // nodes），新数据到达后再刷新一次，不会闪回「加载中」。
      for (const pid of [...dsmSubTrees.keys()]) dsmFetchSubTree(pid)
      dsmLoadTrashIds()
      if (dsmRepaintDots) dsmRepaintDots()
    } catch (e) { paintToast('操作失败：' + String((e && e.message) || e)) }
  }
  // 从所有缓存的子代理树里递归摘掉一个 id（含它的整棵子树）。
  function dsmDropSubagentFromTrees(sid) {
    const target = String(sid)
    const prune = (nodes) => (nodes || []).filter((n) => String(n.sessionId) !== target).map((n) => ({ ...n, children: prune(n.children) }))
    for (const [pid, rec] of dsmSubTrees) {
      if (!rec || !Array.isArray(rec.nodes)) continue
      dsmSubTrees.set(pid, { ...rec, nodes: prune(rec.nodes) })
    }
  }
  function dsmToggleSubs(badge) {
    const pid = badge && badge.dataset ? badge.dataset.dsmParentId : null
    if (!pid) return
    if (sidebarAdapter.disabled) {
      paintToast('侧栏适配器已停用（上游结构变化），请改从 设置 → 会话管理 查看子会话')
      return
    }
    if (dsmSubsOpen.has(pid)) { dsmSubsOpen.delete(pid); dsmSubTrees.delete(pid); dsmSubWarmTries.delete(pid) } else { dsmSubsOpen.add(pid) }
    dsmSaveSubsOpen()
    if (dsmRepaintDots) dsmRepaintDots()
  }
  function dsmDropSubList(row, pid) {
    const parent = row.parentNode
    if (!parent) return
    for (const el of parent.children) {
      if (el.getAttribute && el.getAttribute('data-dsm-subs') === pid) { el.remove(); break }
    }
  }
  // 把某父会话的子代理树同步到它下方。全程幂等：容器只在缺失时创建，内容
  // 只在签名变化时重写——否则自己的写入会再次触发 MutationObserver 死循环。
  function dsmSyncSubList(row, pid) {
    const parent = row.parentNode
    if (!parent) return
    const open = dsmSubsOpen.has(pid)
    let box = null
    for (const el of parent.children) {
      if (el.getAttribute && el.getAttribute('data-dsm-subs') === pid) { box = el; break }
    }
    if (!open) { if (box) box.remove(); return }
    const rec = dsmSubTrees.get(pid)
    if (!rec) { dsmFetchSubTree(pid); return }
    if (!box) {
      box = document.createElement('div')
      box.setAttribute('data-dsm-subs', pid)
      box.className = 'dsm-subs'
      parent.insertBefore(box, row.nextSibling)
    } else if (box.nextElementSibling !== row.nextSibling && box.previousElementSibling !== row) {
      // React 重排后容器可能不在原位：搬回父行下方。
      parent.insertBefore(box, row.nextSibling)
    }
    const flat = []
    const walk = (nodes, depth) => { for (const n of nodes || []) { flat.push([n, depth]); if (depth < 4) walk(n.children, depth + 1) } }
    walk(rec.nodes, 0)
    // v3.6.2 #8：树里 title 为 null（未暖/失败）的子节点用侧栏权威标题回落
    // 参与签名与渲染——权威后到时签名变化，展开态就地补写，不再定格短 id。
    const effTitle = (n) => n.title || dsmAuthoritativeTitles.get(String(n.sessionId)) || ''
    // 签名要带上「预热是否在途」：它从忙转闲时冷行的呈现要从骨架换成终态，
    // 而 nodes 本身可能一个字都没变——不进签名就永远刷不出来。
    const warming = subTreeWarming({ warmPending: dsmWarmPending, refinePending: dsmRefinePending, status: rec.status })
    const sig = rec.status + '|' + (warming ? 1 : 0) + '|' + flat.map(([n, d]) => [n.sessionId, effTitle(n), n.live ? 1 : 0, n.sizeBytes, n.side ? 1 : 0, d].join(':')).join(';')
    if (box.dataset.dsmSig === sig) return
    box.dataset.dsmSig = sig
    // 入场动画只在「刚展开」这一次跑。标题预热到位后整段会重建，若每次都重放
    // 动画，9 行会齐刷刷再闪一遍——那不是雅，是抖。
    const entering = box.dataset.dsmEntered !== '1'
    box.textContent = ''
    if (rec.status === 'loading' && !flat.length) {
      const p = document.createElement('div'); p.className = 'dsm-sub-note'; p.textContent = '加载子会话…'; box.appendChild(p); return
    }
    if (rec.status === 'error') {
      const p = document.createElement('div'); p.className = 'dsm-sub-note'; p.textContent = '子会话加载失败：' + (rec.error || '未知错误'); box.appendChild(p); return
    }
    if (!flat.length) {
      const p = document.createElement('div'); p.className = 'dsm-sub-note'; p.textContent = '该会话没有子会话'; box.appendChild(p); return
    }
    const canPurgeSub = dsmActionCapability('physicalPurge', 'purge')
    for (const [i, [n, depth]] of flat.entries()) {
      const r = document.createElement('div')
      r.className = 'dsm-sub-row' + (n.live ? ' dsm-sub-live' : '')
      r.style.paddingLeft = String(14 + depth * 12) + 'px'
      if (entering) {
        r.classList.add('dsm-sub-enter')
        r.style.animationDelay = subRowStaggerMs(i) + 'ms'
      }
      // 整行可点：走官方 sessions.open / openSubagent 打开这个绑定子会话。
      // 行内按钮自己 stopPropagation，不会误触发。
      const rowNoun = n.side ? '旁支' : '子代理'
      r.title = '打开这个' + rowNoun + '会话'
      r.addEventListener('click', async () => {
        const res = await dsmOpenSessionById(n.sessionId, n.parentSession || pid, n.side ? 'side' : '')
        if (res === 'ok') return
        const msg = openSubagentToast(res, n.title, 'sidebar', n.side ? 'side' : '')
        paintToast(msg.text, msg.kind)
      })
      const lab = subRowLabel({ title: effTitle(n), sessionId: n.sessionId, warming, origin: n.side ? 'side' : '' })
      const name = document.createElement('span')
      name.className = 'dsm-sub-name' + (lab.kind === 'skeleton' ? ' dsm-sub-skeleton' : lab.kind === 'unnamed' ? ' dsm-sub-unnamed' : '')
      name.textContent = lab.text
      name.title = n.sessionId
      r.appendChild(name)
      if (n.side) {
        const sideTag = document.createElement('span')
        sideTag.className = 'dsm-tag dsm-tag-side'
        sideTag.textContent = '旁支'
        sideTag.title = '从父会话分叉出的旁支对话（DSH 0.3+），生命周期跟随父会话'
        r.appendChild(sideTag)
      }
      const meta = document.createElement('span')
      meta.className = 'dsm-sub-meta'
      meta.textContent = n.live ? '运行中' : (fmtBytes(n.sizeBytes) || '已结束')
      r.appendChild(meta)
      const acts = document.createElement('span')
      acts.className = 'dsm-sub-acts'
      const del = document.createElement('button')
      del.type = 'button'
      del.className = 'dsm-sub-btn'
      del.textContent = '删除'
      del.title = '移入回收站，可在回收站恢复'
      del.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); dsmSubAction(n.sessionId, 'delete') })
      acts.appendChild(del)
      // 彻底删除是破坏性操作，只放在会话管理面板里（那里有二次确认、回收站
      // 与墓碑一整套安全网）。侧栏只提供「删除」（进回收站，可恢复）。
      r.appendChild(acts)
      box.appendChild(r)
    }
    box.dataset.dsmEntered = '1'
  }
  // MutationObserver 增量驱动为主（childList + 属性 + 文本），彻底替代高频率
  // 全表定时扫描；保留一个低频兜底 tick 处理无 DOM 变化的状态迁移，且后台
  // 标签页完全不跑。回收站/墓碑集合的刷新也挂在这个兜底上（每 8 拍 ≈ 32s）。
  let raf = 0
  const schedulePaint = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; paint() }) }
  const FALLBACK_TICK_MS = 4000
  const tick = () => {
    if (typeof document !== 'undefined' && document.hidden) return
    // v3.6.2 C：预热在途时每拍（4s）都拉 sidebar-state，补齐结果立刻浮现；
    // 空闲时维持低频 32s（3.4.1 移除全表轮询的性能决策不回退——这里轮询的
    // 是轻量 authority 路由，且仅在有活可补的窗口期加速）。T1：精判同闸。
    const cadence = (dsmWarmPending || dsmRefinePending) ? 1 : 8
    if (++dsmTrashTick % cadence === 0) dsmLoadTrashIds()
    paint()
  }
  tick()
  dsmLoadTrashIds()
  // v3.6.2 C：冷启动快速二拍——首拉响应可能仍被空白精判/预热排队压着，
  // 1.5s 后再拉一次，把「⑂ 分支」等后到信息的台阶从 32s 缩到秒级。
  const coldSecondBeat = setTimeout(() => dsmLoadTrashIds(), 1500)
  paint()
  // 收窄到列表根：流式输出期间不再逐帧唤醒全表重绘（见 dsmObserveSidebar）。
  // paint 内部仍用全文档查询——收窄的是「何时重绘」，不是「重绘看哪些行」，
  // 后者一旦上游把行渲染到 tree 之外就会漏。
  const watcher = dsmObserveSidebar(schedulePaint, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-state', 'aria-selected', 'class', 'style'],
    characterData: true,
  })
  const tickTimer = setInterval(tick, FALLBACK_TICK_MS)
  // 插件卸载（HMR / 停用）时整场清退：没有这一步，interval 和 observer 会
  // 跟着旧闭包活到页面关闭，注入节点也会留在侧栏上。
  return () => {
    clearInterval(tickTimer)
    clearTimeout(coldSecondBeat)
    watcher.dispose()
    dsmOffSubWarmDone()
    dsmNotifySink = null
    dsmTeardownSidebarAug()
  }
}

// Cross-workspace drag/drop for the native DSH sidebar. DSH does not expose a
// sidebar-row plugin slot, so the adapter discovers session/workspace rows from
// their React fiber nodes, while the actual move remains entirely host-owned.
// The existing “移动会话” menu is also the keyboard-accessible fallback.
// 安装纪律与下面的自动滚动一致：原先这里用模块级布尔 early-return，且没有任何
// 卸载路径。cordis 的 HMR 会重新求值整个模块（布尔归零）却保留旧的 document
// 监听器，于是每热更一次就多一套 pointerdown/drag* 处理器和定时器——同一次拖放
// 被处理两遍。改成全局句柄 + 世代 token：无条件摘掉上一代，cleanup 只在 token
// 还对得上时才动手。
const WORKSPACE_DRAG_KEY = Symbol.for('dsh.sessions-manager.workspace-drag')
// 「当前拖的是一条会话行」——自动滚动只认这个状态。从 Finder 拖文件、拖选文本、
// 拖图片进窗口同样会触发 dragover，那些绝不该把侧栏滚起来。
let dsmSessionDragActive = false
function installSidebarWorkspaceDrag() {
  if (typeof document === 'undefined') return null
  const previous = globalThis[WORKSPACE_DRAG_KEY]
  if (previous && typeof previous.dispose === 'function') {
    try { previous.dispose() } catch (e) { /* 上一代坏了也要继续装新的 */ }
  }
  const disposers = []
  const on = (type, handler, capture) => {
    document.addEventListener(type, handler, capture)
    disposers.push(() => document.removeEventListener(type, handler, capture))
  }
  let sessions = new Map()
  let dragging = null
  let moving = false

  // 识别统一走 sidebarAdapter（可版本化、可整体降级）；adapter 停用后拖拽
  // 行为整体退出，不残留在官方侧栏上。
  const sessionForRow = (row) => {
    const { node, group } = sidebarAdapter.recognize(row)
    return sessionForNodes(group ? [node, group].filter(Boolean) : [node], sessions)
  }
  const workspaceForRow = (row) => {
    // A session row's fiber chain also contains its parent workspace node.
    // Reject it explicitly so only the visible workspace header is a drop zone.
    if (sessionForRow(row)) return null
    const { group } = sidebarAdapter.recognize(row)
    return group ? workspaceForNodes([group]) : null
  }
  const eventRow = (event) => {
    for (const item of event.composedPath ? event.composedPath() : []) {
      if (item instanceof Element && item.getAttribute('role') === 'treeitem') return item
    }
    return event.target instanceof Element ? event.target.closest('[role="treeitem"]') : null
  }
  const toast = (message) => {
    const el = document.createElement('div')
    el.className = 'dsm-toast'
    el.setAttribute('role', 'status')
    el.textContent = message
    document.body.appendChild(el)
    setTimeout(() => el.remove(), toastDurationFor(message))  // T2：并轨按字数定时
  }
  const clearVisuals = () => {
    document.querySelectorAll('.dsm-drag-source,.dsm-drop-target').forEach((el) => el.classList.remove('dsm-drag-source', 'dsm-drop-target'))
  }
  const decorateRows = () => {
    if (sidebarAdapter.disabled) return
    document.querySelectorAll('[role="treeitem"]').forEach((row) => {
      const session = sessionForRow(row)
      const ws = workspaceForRow(row)
      if (session) {
        row.setAttribute('aria-description', '可拖动到其他工作区；键盘用户可通过更多菜单中的移动会话操作')
      }
      if (ws) row.setAttribute('data-dsm-workspace-drop', '')
    })
  }
  const refresh = async () => {
    try {
      const sessionResult = await postJSON('/archived-sessions/sessions', {})
      sessions = new Map((sessionResult.items || []).map((item) => [String(item.sessionId), item]))
      decorateRows()
    } catch (e) { /* sidebar enhancement remains optional */ }
  }

  // Capture before DSH's delegated React handlers. DSH reserves the same
  // native drag gesture for reordering sessions inside one group; only a real
  // workspace-heading target is intercepted here, so same-group sorting keeps
  // its official behavior.
  // 指针按下先于 dragstart 数十到数百毫秒，正好用来给「Map 里还没有的行」预热：
  // replace the 5s poll with a just-in-time fetch, so a brand-new session is
  // draggable on the first gesture without a background poll.
  on('pointerdown', (event) => {
    if (moving) return
    const row = eventRow(event)
    if (!row || sessionForRow(row)) return
    maybeRefresh()
  }, true)

  on('dragstart', (event) => {
    dsmSessionDragActive = false
    if (sidebarAdapter.disabled) return
    const moveCapability = dsmActionCapability('relocateSession') || dsmActionCapability('move')
    if (!moveCapability || !moveCapability.available) return
    const row = eventRow(event)
    const item = row && sessionForRow(row)
    if (!item || moving) return
    dragging = item
    dsmSessionDragActive = true
    row.classList.add('dsm-drag-source')
  }, true)
  on('dragover', (event) => {
    const row = eventRow(event)
    const target = row && workspaceForRow(row)
    if (!dragging || !target || moving) return
    if (!canDropOnWorkspace(dragging, target)) return
    event.preventDefault()
    event.stopPropagation()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    document.querySelectorAll('.dsm-drop-target').forEach((el) => { if (el !== row) el.classList.remove('dsm-drop-target') })
    row.classList.add('dsm-drop-target')
  }, true)
  on('drop', async (event) => {
    const row = eventRow(event)
    const item = dragging
    const target = row && workspaceForRow(row)
    if (!item || !target || moving || !canDropOnWorkspace(item, target)) return
    event.preventDefault()
    event.stopPropagation()
    moving = true
    clearVisuals()
    row.classList.add('dsm-drag-busy')
    try {
      const result = await postActiveAware('/archived-sessions/move', { sessionId: item.sessionId, targetPath: target.path, targetWorkspaceId: target.workspaceId })
      // 会话被 DSH 打开时服务端只登记排队：磁盘与工作区分组都没动。这条路径绝不能
      // 本地改行 + 报成功——那会让用户以为移动已完成，而侧栏刷新后该行又跳回原工作区
      //（用户 2026-09-10 报的「说移动成功但还在原工作区」就是这个）。排队时只如实说明。
      if (result && result.queued) {
        await dsmLoadTrashIds()
        toast(result.notes && result.notes.length ? result.notes.join(' ') : '该会话仍被 DSH 占用，已排队待移动；释放后会自动完成。')
        return
      }
      sessions.set(item.sessionId, { ...item, workspaceId: result.workspaceId || target.workspaceId || item.workspaceId, workspacePath: result.workspacePath || target.path, workspaceTitle: result.workspaceTitle || target.title })
      await dsmLoadTrashIds()
      toast(result && result.already
        ? `已在「${result.workspaceTitle || target.title}」`
        : `已移到「${result.workspaceTitle || target.title}」`)
    } catch (error) {
      toast('移动失败：' + String((error && error.message) || error))
    } finally {
      moving = false
      dragging = null
      dsmSessionDragActive = false
      row.classList.remove('dsm-drag-busy')
      decorateRows()
    }
  }, true)
  on('dragend', () => {
    dragging = null
    dsmSessionDragActive = false
    clearVisuals()
  }, true)

  let decorateTimer = null
  const scheduleDecorate = () => {
    if (decorateTimer) return
    decorateTimer = requestAnimationFrame(() => { decorateTimer = null; decorateRows() })
  }
  refresh()
  // 同样收窄到列表根：decorateRows 会逐行走 React fiber 找会话，
  // 挂在 body 上时流式输出每帧都会把它唤醒一遍，代价比 paint 还高。
  const dragWatcher = dsmObserveSidebar(scheduleDecorate, { childList: true, subtree: true })
  // 原先这里每 5s 无脑全表刷新一次。该接口在 host 侧要遍历全部会话，
  // 大库（issue #1: 49 会话 / 14 万帧）上每次都是一次重活，页面挂着就一直占宿主 CPU，
  // 连累 session.history 之类 RPC 超时。拖拽元数据根本不需要 5s 精度：
  //   - 背景标签页完全不刷新
  //   - 前台每 60s 兜底一次
  //   - 标签页重新可见、或真正开始拖拽而 Map 里没有该行时，按需刷新
  let lastRefreshAt = Date.now()
  const maybeRefresh = () => {
    if (typeof document !== 'undefined' && document.hidden) return
    lastRefreshAt = Date.now()
    return refresh()
  }
  const REFRESH_MS = 60000
  const refreshTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return
    if (Date.now() - lastRefreshAt < REFRESH_MS) return
    maybeRefresh()
  }, REFRESH_MS)
  on('visibilitychange', () => {
    if (document.hidden) return
    if (Date.now() - lastRefreshAt < 30000) return
    maybeRefresh()
  })
  const handle = {
    dispose: () => {
      clearInterval(refreshTimer)
      dragWatcher.dispose()
      for (const off of disposers) { try { off() } catch (e) { /* 逐个摘，坏一个不影响其余 */ } }
      dsmSessionDragActive = false
    },
  }
  globalThis[WORKSPACE_DRAG_KEY] = handle
  return () => {
    // HMR：旧 cleanup 晚于新 apply，token 对不上说明这一代已被接管，别摘新的。
    if (globalThis[WORKSPACE_DRAG_KEY] !== handle) return
    delete globalThis[WORKSPACE_DRAG_KEY]
    handle.dispose()
  }
}

/**
 * 拖拽自动滚动：会话列表经常比侧栏高得多，把会话往列表顶端（或底端）拖时，
 * 视口外的工作区标题够不着。这里只观察原生 drag 事件、只滚侧栏里那个
 * role="tree" 的滚动容器，不参与、也不改变 DSH 自己的拖放判定。
 *
 * 安装纪律（HMR 安全）：cordis 的 HMR 是「先 apply 新模块，再跑旧模块的
 * cleanup」。按版本号 early-return 会让新实例误以为自己已经装好，紧接着旧
 * cleanup 把监听器摘掉 —— 自动滚动从此永久失效。所以这里**无条件**摘掉上一代，
 * 再用 token 认领自己这一份；cleanup 只在 token 还对得上时才动手。
 */
const DRAG_AUTO_SCROLL_VERSION = 2
const DRAG_AUTO_SCROLL_KEY = Symbol.for('dsh.sessions-manager.drag-auto-scroll')
const DRAG_AUTO_SCROLL_EDGE = 64
const DRAG_AUTO_SCROLL_MAX_STEP = 20
const DRAG_AUTO_SCROLL_HOVER_SYNC_MS = 120
// 侧栏外拖拽时不必每个 dragover 都重新上溯 DOM：容器没找到就按这个间隔重试。
const DRAG_AUTO_SCROLL_RESOLVE_RETRY_MS = 120

function installSidebarDragAutoScroll() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null
  const previous = globalThis[DRAG_AUTO_SCROLL_KEY]
  if (previous && typeof previous.dispose === 'function') {
    try { previous.dispose() } catch (error) { /* 上一代坏了也要继续装新的 */ }
  }
  const token = Symbol('dsm-drag-auto-scroll')
  const state = { x: 0, y: 0, raf: 0, container: null, lastResolve: 0, lastHoverSync: 0, dataTransfer: null }
  // 先读 role（属性，O(1)）再算样式：原先每个祖先都跑一次 querySelector，60 次/秒
  // 的 dragover 在长侧栏上等于持续子树扫描。
  const scrollableTreeAt = (node) => {
    let el = node instanceof Element ? node : null
    while (el !== null && el !== document.body && el !== document.documentElement) {
      if (el.getAttribute('role') === 'tree') {
        const overflowY = window.getComputedStyle(el).overflowY
        if ((overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay')
          && el.scrollHeight - el.clientHeight > 1) return el
      }
      el = el.parentElement
    }
    return null
  }
  // 光标停在列表上方（侧栏标题一带）时 target 已经不在列表里；挑「横向覆盖光标、
  // 且最靠左」的那棵树——文档里可能还有别的 role="tree"（设置面板等），
  // 盲取 querySelector 的第一个会滚错容器。
  const sidebarTreeUnder = () => {
    let best = null
    let bestLeft = Infinity
    document.querySelectorAll('[role="tree"]').forEach((el) => {
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0) return
      if (state.x < rect.left || state.x > rect.right) return
      if (rect.left < bestLeft) { best = el; bestLeft = rect.left }
    })
    return best
  }
  const resolveContainer = (target) => scrollableTreeAt(target) || scrollableTreeAt(sidebarTreeUnder())
  const speedAt = (container) => {
    const rect = container.getBoundingClientRect()
    return dragAutoScrollStep({
      y: state.y,
      top: rect.top,
      bottom: rect.bottom,
      edge: DRAG_AUTO_SCROLL_EDGE,
      maxStep: DRAG_AUTO_SCROLL_MAX_STEP,
    })
  }
  // 滚动之后光标下的行换了，浏览器不会补发 dragover；补一条合成事件，让目标
  // 高亮（本插件）与插入标记（DSH 原生排序）跟着滚动后的位置走。
  // 必须复用真实拖拽的 dataTransfer：空 DataTransfer 没有 types，上游若按 types
  // 判定「这是不是会话拖拽」，会把插入标记判成非拖拽，反而清掉高亮。
  const syncHover = () => {
    if (!dsmSessionDragActive) return
    const now = Date.now()
    if (now - state.lastHoverSync < DRAG_AUTO_SCROLL_HOVER_SYNC_MS) return
    state.lastHoverSync = now
    if (typeof DragEvent !== 'function' || !state.dataTransfer) return
    const target = document.elementFromPoint(state.x, state.y)
    if (target === null) return
    try {
      target.dispatchEvent(new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: state.x,
        clientY: state.y,
        dataTransfer: state.dataTransfer,
      }))
    } catch (error) { /* 合成事件失败不影响滚动本身 */ }
  }
  const tick = () => {
    state.raf = 0
    const container = state.container
    // 没有可滚容器就不必空转 rAF：下一次 dragover 会重新启动循环。
    if (!dsmSessionDragActive || container === null || !container.isConnected) return
    const step = speedAt(container)
    if (step !== 0) {
      const before = container.scrollTop
      container.scrollTop = before + step
      if (container.scrollTop !== before) syncHover()
    }
    state.raf = window.requestAnimationFrame(tick)
  }
  const stop = () => {
    state.container = null
    state.lastResolve = 0
    state.dataTransfer = null
    if (state.raf !== 0) window.cancelAnimationFrame(state.raf)
    state.raf = 0
  }
  const onDragOver = (event) => {
    // 真实拖拽的 dataTransfer 只在事件期间有效，缓存给滚动后的合成 dragover 复用。
    if (event.dataTransfer) state.dataTransfer = event.dataTransfer
    if (!dsmSessionDragActive) { stop(); return }
    if (event.clientX === 0 && event.clientY === 0) return
    state.x = event.clientX
    state.y = event.clientY
    if (state.container === null || !state.container.isConnected) {
      const target = event.target instanceof Element ? event.target : null
      // 光标已经在列表行上（treeitem）时立刻解析，不必等重试窗口；只有在侧栏
      // 之外拖着走时才节流，避免每帧上溯 DOM。
      const insideList = target !== null && target.closest('[role="treeitem"]') !== null
      const now = Date.now()
      if (insideList || now - state.lastResolve >= DRAG_AUTO_SCROLL_RESOLVE_RETRY_MS) {
        state.lastResolve = now
        state.container = resolveContainer(target)
      }
    }
    if (state.container !== null && state.raf === 0) state.raf = window.requestAnimationFrame(tick)
  }
  document.addEventListener('dragover', onDragOver, true)
  document.addEventListener('dragend', stop, true)
  document.addEventListener('drop', stop, true)
  window.addEventListener('blur', stop)
  const dispose = () => {
    document.removeEventListener('dragover', onDragOver, true)
    document.removeEventListener('dragend', stop, true)
    document.removeEventListener('drop', stop, true)
    window.removeEventListener('blur', stop)
    stop()
    const current = globalThis[DRAG_AUTO_SCROLL_KEY]
    if (current !== undefined && current.token === token) delete globalThis[DRAG_AUTO_SCROLL_KEY]
  }
  globalThis[DRAG_AUTO_SCROLL_KEY] = { version: DRAG_AUTO_SCROLL_VERSION, token, dispose }
  return dispose
}

export function apply(ctx) {
  dsmClientCtx = ctx
  dsmLoadCapabilities()
  // 活跃会话心跳：页面隐藏时不发（用户没在看；host 侧 TTL 到期后自然失效，
  // 于是「无法证明活跃」→ 放行移动，不会把会话永久锁死）。
  const beat = () => {
    if (typeof document !== 'undefined' && document.hidden) return
    reportActiveSession(false).catch(() => {})
  }
  beat()
  const beatTimer = setInterval(beat, DSM_ACTIVE_HEARTBEAT_MS)
  const beatAc = typeof AbortController !== 'undefined' ? new AbortController() : null
  if (beatAc && typeof document !== 'undefined' && document.addEventListener) {
    // 标签页重新可见：立刻补一次（切回来后第一件事就可能是移动）。
    document.addEventListener('visibilitychange', () => { if (!document.hidden) beat() }, { signal: beatAc.signal })
  }
  ctx.effect(() => () => { clearInterval(beatTimer); if (beatAc) beatAc.abort() })
  installSettingsNavIcons(ctx)
  // 会话 ⋯ 菜单：0.2.2+ 走官方 contextMenus 数据注册，旧版回退 DOM 注入。
  // 返回的 disposer 挂到 cordis effect，插件停用 / HMR 时把 MutationObserver
  // 与注入节点一并摘干净（数据菜单那条路自带 ctx.effect，不需要额外清理）。
  const disposeMenuAug = installSidebarSessionMenuAug(ctx)
  if (disposeMenuAug) ctx.effect(() => disposeMenuAug)
  // 首拍（apply 当刻）DOM 还没渲染，界面自证只能是空的。这里在两次「已经能看见
  // 侧栏」的时点重报一次，host 侧 /capabilities 才能反映真实渲染结果。
  for (const delay of [2500, 9000]) {
    const timer = setTimeout(() => { dsmLoadCapabilities().catch(() => {}) }, delay)
    if (typeof timer.unref === 'function') timer.unref()
    ctx.effect(() => () => clearTimeout(timer))
  }
  // 侧栏增强的卸载清退挂到 cordis effect：插件停用/HMR 时 interval、
  // MutationObserver 与全部注入 DOM 一并回收（否则泄漏到页面关闭）。
  const disposeSidebarDots = installSidebarStatusDots()
  if (disposeSidebarDots) ctx.effect(() => disposeSidebarDots)
  const disposeWorkspaceDrag = installSidebarWorkspaceDrag()
  if (disposeWorkspaceDrag) ctx.effect(() => disposeWorkspaceDrag)
  // 拖拽自动滚动只挂原生 drag 监听，插件停用 / HMR 时靠返回的 disposer 摘干净。
  // 不能写成 `ctx.effect(() => () => globalThis[key].dispose())`：HMR 时旧 cleanup
  // 晚于新 apply 执行，按全局键摘除会连新一代的监听器一起摘掉（即 install 那段
  // 注释里说的死锁）。
  const disposeDragAutoScroll = installSidebarDragAutoScroll()
  if (disposeDragAutoScroll) ctx.effect(() => disposeDragAutoScroll)
  const workspacesSvc = ctx.get('workspaces')
  // 设置左导航图标：id 必须与下面 `settings.section` 的贡献一致，外壳按 id 配对
  // （`renderSlot('settings.section.icon', ..., { only: row.id, fallback: navIcon(id) })`）。
  // 配对成功后 fallback 的齿轮不再渲染，行里只剩我们这一颗。
  // 0.2.2 之前没有声明该槽：`slots.inject` 会一直等声明、不执行回调，旧壳自动
  // 落回 NAV_CSS 的遮罩路径，不需要额外分支。
  ctx.slots.inject('settings.section.icon', () =>
    ctx.slots.register(
      { name: 'settings.section.icon', id: 'session-manager' },
      (props) => <ArchiveBoxIcon {...props} />,
    ),
  )
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      { name: 'settings.section', id: 'session-manager', order: 90, label: '会话管理' },
      (props) => <SessionPanel {...props} workspacesSvc={workspacesSvc} />,
    ),
  )
}
