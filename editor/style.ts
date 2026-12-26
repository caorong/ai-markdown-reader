export const css = `
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{display:flex;flex-direction:column;background:var(--orca-background);color:var(--orca-foreground);font:13px/1.5 var(--orca-font-sans);overflow:hidden}
button,textarea,select{font:inherit;color:inherit}
button{background:none;border:1px solid transparent;border-radius:var(--orca-radius,6px);padding:3px 9px;cursor:pointer}
button:hover{background:var(--orca-accent);color:var(--orca-accent-foreground)}
button:disabled{opacity:.45;cursor:default}
button.primary{background:var(--orca-primary);color:var(--orca-primary-foreground)}
button.primary:hover{opacity:.88}
button.line{border-color:var(--orca-border)}
:focus-visible{outline:2px solid var(--orca-ring);outline-offset:1px}
[hidden]{display:none!important}
.muted{color:var(--orca-muted-foreground)}
.bar{display:flex;align-items:center;gap:6px;padding:5px 10px;border-bottom:1px solid var(--orca-border);min-height:36px}
.bar .title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center}
.main{flex:1;display:flex;min-height:0;position:relative}
.toc{width:220px;flex:none;overflow:auto;border-right:1px solid var(--orca-border);padding:8px 6px}
.toc button{display:flex;gap:6px;width:100%;text-align:left;padding:5px 8px;color:var(--orca-muted-foreground)}
.toc button span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.toc button.on{background:var(--orca-accent);color:var(--orca-accent-foreground);font-weight:600}
.unread{display:inline-block;flex:none;align-self:center;width:8px;height:8px;border-radius:50%;background:#3b82f6;margin-left:6px}
.card{position:relative}
.card>.unread{position:absolute;top:-4px;right:-4px}
.count{font-size:11px;opacity:.75}
.page{flex:1;min-width:0;overflow:auto;position:relative}
article{max-width:max(46em,min(62%,56em));margin:0 auto;padding:36px 28px 24px;font-size:var(--size,16px);line-height:1.85;overflow-wrap:break-word;line-break:strict}
article h1{font-size:1.5em;line-height:1.4;margin:0 0 1.2em}
article h2{font-size:1.25em;margin:1.8em 0 .8em}
article h3{font-size:1.1em;margin:1.5em 0 .6em}
article p{margin:0 0 1.1em}
article img{max-width:100%;display:block;margin:1.2em auto}
article blockquote{margin:1.2em 0;padding:.1em 1em;border-left:3px solid var(--orca-border);color:var(--orca-muted-foreground)}
article pre{background:var(--orca-muted);padding:12px;border-radius:var(--orca-radius,6px);overflow:auto;line-height:1.5}
code{font-family:var(--orca-font-mono);font-size:.88em}
article table{border-collapse:collapse;display:block;overflow:auto}
article td,article th{border:1px solid var(--orca-border);padding:5px 10px}
article hr{border:0;border-top:1px solid var(--orca-border);margin:2em 0}
a[data-href]{text-decoration:underline;text-underline-offset:3px;cursor:pointer}
mark{background:rgba(234,179,8,.22);color:inherit;cursor:pointer;border-radius:2px}
mark.on{background:rgba(234,179,8,.45)}
mark.spot{background:rgba(59,130,246,.28);cursor:auto}
.bar button.on{background:var(--orca-accent);color:var(--orca-accent-foreground)}
.guide{max-width:52em;margin:0 auto;padding:20px 28px 72px}
.guide>.roles{margin-top:12px}
.guide>.roles button{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.guide-text{font-size:var(--size,16px);line-height:1.7;overflow-wrap:anywhere}
.guide-text h1,.guide-text h2,.guide-text h3{font-size:1.1em;margin:1.6em 0 .6em}
.guide-text p{margin:.3em 0}
.guide-text ul,.guide-text ol{padding-left:1.3em;margin:.4em 0}
.guide-text li{margin:.5em 0}
.guide-text blockquote{margin:.4em 0 .8em;padding:0 0 0 10px;border-left:3px solid var(--orca-border);font-size:.9em;color:var(--orca-muted-foreground)}
.guide-text table{border-collapse:collapse;display:block;overflow:auto}
.guide-text td,.guide-text th{border:1px solid var(--orca-border);padding:4px 8px}
.guide-text pre{overflow:auto;background:var(--orca-muted);padding:8px;border-radius:6px}
.jump{padding:1px 6px;margin-left:-6px;color:var(--orca-foreground);text-align:left}
.pager{max-width:max(calc(46*var(--size,16px)),min(62%,calc(56*var(--size,16px))));margin:0 auto;padding:8px 28px 72px;display:flex;justify-content:space-between;gap:12px}
.latin article{max-width:max(40em,min(62%,48em));line-height:1.7}
.latin .pager{max-width:max(calc(40*var(--size,16px)),min(62%,calc(48*var(--size,16px))))}
.side{width:340px;flex:none;overflow:auto;border-left:1px solid var(--orca-border);padding:10px}
.tabs{display:flex;gap:4px;margin-bottom:10px}
.tabs button.on{background:var(--orca-accent);color:var(--orca-accent-foreground)}
.card{border:1px solid var(--orca-border);background:var(--orca-card);color:var(--orca-card-foreground);border-radius:8px;padding:10px 12px;margin-bottom:10px}
.card.on{border-color:var(--orca-ring)}
.quote{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;border:0;border-left:3px solid rgba(234,179,8,.7);border-radius:0;padding:0 0 0 8px;text-align:left;width:100%;color:var(--orca-muted-foreground)}
.quote:hover{background:none;color:inherit}
.insight{margin:10px 0 0;padding:7px 9px;border-radius:6px;background:rgba(234,179,8,.14);white-space:pre-wrap;overflow-wrap:anywhere}
.turn{margin-top:10px;overflow-wrap:anywhere}
.turn .who{font-size:11px;color:var(--orca-muted-foreground);display:flex;gap:6px}
.turn .mine{white-space:pre-wrap}
.turn p{margin:.3em 0 .6em}
.turn pre{overflow:auto;background:var(--orca-muted);padding:8px;border-radius:6px}
.turn ul,.turn ol{padding-left:1.4em;margin:.3em 0}
.status{margin-top:8px;font-size:12px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:var(--orca-muted-foreground)}
.dot{width:7px;height:7px;border-radius:50%;background:currentColor;animation:pulse 1.4s infinite}
@keyframes pulse{50%{opacity:.25}}
@media (prefers-reduced-motion:reduce){.dot{animation:none}}
.row{display:flex;align-items:center;gap:6px;margin-top:8px;flex-wrap:wrap}
.row .grow{flex:1}
input[type=text]{font:inherit;min-width:180px;padding:5px 8px;border:1px solid var(--orca-input,var(--orca-border));border-radius:6px;background:var(--orca-background);color:var(--orca-foreground)}
textarea{width:100%;resize:vertical;min-height:62px;padding:8px;border:1px solid var(--orca-input,var(--orca-border));border-radius:6px;background:var(--orca-background);color:var(--orca-foreground)}
.target{display:flex;align-items:center;gap:6px;min-width:0;max-width:200px}
.name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.caret{font-size:10px;opacity:.6}
.agent-icon{width:16px;height:16px;flex:none}
.menu{position:fixed;z-index:10;width:min(350px,calc(100vw - 16px));overflow:auto;padding:5px;border:1px solid var(--orca-border);border-radius:10px;background:var(--orca-popover);color:var(--orca-popover-foreground);box-shadow:0 8px 30px rgba(0,0,0,.24)}
.menu .heading{padding:7px 8px 5px;font-size:12px;font-weight:600;color:var(--orca-muted-foreground)}
.menu hr{border:0;border-top:1px solid var(--orca-border);margin:5px -5px}
.item{display:flex;align-items:center;gap:8px;width:100%;padding:7px 8px;text-align:left}
.item.on,.item:hover:not(:disabled),.item:focus-visible{background:var(--orca-accent);color:var(--orca-accent-foreground)}
.item:focus-visible{outline:none}
.item .words{display:flex;flex-direction:column;min-width:0;flex:1}
.item .name{font-weight:600}
.item .detail{font-size:12px;color:var(--orca-muted-foreground)}
.state{width:12px;flex:none;font-size:11px;text-align:center;color:var(--orca-muted-foreground)}
.state.working::before,.state.blocked::before,.state.waiting::before{content:'';display:inline-block;width:7px;height:7px;border-radius:50%;background:#3b82f6}
.state.blocked::before,.state.waiting::before{background:#f59e0b}
.roles{display:flex;gap:4px;flex-wrap:wrap}
.roles button{border-color:var(--orca-border)}
.roles button.on{background:var(--orca-primary);color:var(--orca-primary-foreground);border-color:transparent}
.ask{position:fixed;z-index:5;background:var(--orca-primary);color:var(--orca-primary-foreground);box-shadow:0 2px 10px rgba(0,0,0,.25)}
.ask:hover{background:var(--orca-primary);color:var(--orca-primary-foreground)}
.composer{position:fixed;z-index:6;width:min(420px,calc(100vw - 24px));padding:12px;border:1px solid var(--orca-border);border-radius:10px;background:var(--orca-popover);color:var(--orca-popover-foreground);box-shadow:0 8px 30px rgba(0,0,0,.28)}
.notice{padding:7px 12px;border-bottom:1px solid var(--orca-border);display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:var(--orca-muted)}
.error{color:var(--orca-destructive)}
@media (max-width:1000px){.toc{position:absolute;z-index:4;inset:0 auto 0 0;background:var(--orca-background)}}
@media (max-width:760px){.side{position:absolute;z-index:4;inset:0 0 0 auto;width:min(340px,100%);background:var(--orca-background)}}
`
