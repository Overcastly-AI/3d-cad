/** The mock-ups' styles. Every color comes from packages/design tokens. */
export const css = (c) => `
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%;overflow:hidden;background:${c.carbide};color:${c.mist};font:400 12px/16px "Hanken Grotesk",sans-serif;-webkit-font-smoothing:antialiased}
button,input{font:inherit;color:inherit;background:none;border:0;border-radius:0}
svg{display:block;flex:none}
.frame{position:relative;height:100vh;display:flex;flex-direction:column}
.eb{font:400 10px/14px "Fragment Mono",monospace;letter-spacing:.16em;text-transform:uppercase;color:${c.gauge}}
.num{font-family:"Fragment Mono",monospace;font-variant-numeric:tabular-nums}
.dim{color:${c.gauge}}
.bar{height:44px;flex:none;display:flex;align-items:center;gap:12px;padding:0 12px;background:${c.anvil};border-bottom:1px solid ${c.hairline}}
.word{font:400 16px/1 "Fragment Mono",monospace;letter-spacing:.3em;margin-right:4px}
.crumb{font:400 11px/1 "Fragment Mono",monospace;letter-spacing:.14em;text-transform:uppercase;color:${c.gauge}}
.docname{display:flex;align-items:center;gap:6px;height:32px;padding:0 8px;margin-left:-4px;font:500 14px/1 "Hanken Grotesk",sans-serif;color:${c.mist};border-radius:2px}
.docname svg{color:${c.gauge}}
.unit{height:32px;min-width:32px;padding:0 8px;font:400 12px/1 "Fragment Mono",monospace;color:${c.gauge}}
.grow{flex:1}
.btn{display:inline-flex;align-items:center;gap:8px;height:32px;padding:0 12px;border:1px solid ${c.etch};border-radius:2px;font-weight:500;color:${c.mist};background:${c.anvil};white-space:nowrap}
.btn.primary{background:${c.brass};border-color:${c.brass};color:${c.carbide}}
.btn.flag{border-color:${c.flag}} .btn.flag .mark{color:${c.flag}}
.btn.quiet{border-color:transparent;color:${c.gauge};padding:0 8px}
.sq{width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;color:${c.gauge}}
.avatar{width:32px;height:32px;border-radius:9999px;border:1px solid ${c.etch};display:inline-flex;align-items:center;justify-content:center;font-weight:600;color:${c.mist}}
.band{height:56px;flex:none;display:flex;background:${c.anvil};border-bottom:1px solid ${c.hairline}}
.grp{padding:4px 6px 4px;border-right:1px solid ${c.hairline};min-width:0}
.grp:last-of-type{border-right:0}
.grp .eb{display:flex;align-items:center;gap:3px;padding:0 4px;height:14px;white-space:nowrap}
.tools{display:flex}
.tool{height:32px;min-width:32px;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 8px;color:${c.mist};white-space:nowrap;border-radius:2px}
.tool span{font-size:12px;font-weight:500}
.tool[aria-disabled=true]{opacity:.4}
.find{align-self:center;margin:0 12px 0 auto;display:flex;align-items:center;gap:8px;height:32px;width:208px;padding:0 8px;border:1px solid ${c.hairline};border-radius:2px;background:${c.carbide};color:${c.gauge}}
kbd{font:400 10px/14px "Fragment Mono",monospace;color:${c.gauge};border:1px solid ${c.hairline};border-radius:2px;padding:0 4px;background:${c.carbide}}
.find kbd{margin-left:auto}
.stage{position:relative;flex:1;min-height:0;background-repeat:no-repeat}
.panel{position:absolute;top:12px;width:280px;background:${c.anvil};border:1px solid ${c.hairline};box-shadow:0 2px 6px ${c.carbide}99,0 12px 32px ${c.carbide}CC}
.left{left:12px;max-height:calc(100% - 24px);display:flex;flex-direction:column}
.right{right:12px}
.search{display:flex;align-items:center;height:32px;flex:none;border-bottom:1px solid ${c.hairline};padding-left:10px;gap:8px;color:${c.gauge}}
.search .ph{flex:1}
.search button{width:28px;height:28px;display:flex;align-items:center;justify-content:center}
.search button:last-child{margin-right:2px}
.tree{padding:4px 0;overflow:hidden;min-height:0;position:relative}
.row{position:relative;display:flex;align-items:center;height:24px;padding-right:8px;white-space:nowrap}
.row .tw{width:24px;height:24px;flex:none;display:flex;align-items:center;justify-content:center;color:${c.gauge}}
.row .ic{width:16px;margin-right:7px;color:${c.gauge}}
.row .nm{overflow:hidden;text-overflow:ellipsis}
.row .ct{margin-left:7px;color:${c.gauge};font:400 11px/1 "Fragment Mono",monospace}
.row .end{margin-left:auto;display:flex;align-items:center;color:${c.gauge}}
.row .end button{width:24px;height:24px;display:flex;align-items:center;justify-content:center;color:${c.mist}}
.row.group{color:${c.mist};font-weight:600}
.row.sub .nm{color:${c.gauge}}
.row.off .nm{color:${c.gauge}}
.row.sel{background:${c.carbide};box-shadow:inset 2px 0 0 ${c.brass}}
.row.sel .nm,.row.sel .ic{color:${c.brassHover}}
.row.hov{background:${c.hairline}80}
.row.bad .nm,.row.bad .ic,.flagc{color:${c.flag}}
.rule{height:1px;background:${c.hairline};margin:4px 0}
.why{margin:0 8px 4px 0;padding:4px 8px;border-left:2px solid ${c.flag};color:${c.mist}}
.issue{flex:none;padding:8px 10px;border-bottom:1px solid ${c.hairline};box-shadow:inset 3px 0 0 ${c.flag}}
.issue b{font-weight:600;color:${c.flag}}
.issue .act{display:flex;gap:4px;margin-top:4px;margin-left:-8px}
.link{height:24px;padding:0 8px;color:${c.brass};font-weight:500}
.head{padding:10px 12px 0}
.head h2{font:600 14px/20px "Hanken Grotesk",sans-serif}
.mat{display:flex;align-items:center;gap:10px;margin:8px 12px 0;height:48px;width:calc(100% - 24px);padding:0 10px 0 8px;text-align:left;border:1px solid ${c.hairline};border-radius:2px;background:${c.carbide}}
.ball{width:32px;height:32px;border-radius:9999px;flex:none;background:radial-gradient(circle at 34% 28%,#fff 0,${c.aluminum} 26%,#7b838d 62%,#343b44 92%)}
.ball.steel{background:radial-gradient(circle at 34% 28%,#f4f6f8 0,#8e979f 26%,#535b63 62%,#20262d 92%)}
.mat .chev{margin-left:auto;color:${c.gauge}}
.mass{display:flex;align-items:baseline;gap:6px;padding:12px 12px 8px}
.mass .k{flex:1;color:${c.gauge}}
.mass .v{font:400 20px/24px "Fragment Mono",monospace}
.kv{display:flex;align-items:center;min-height:24px;padding:0 12px;gap:8px}
.kv .k{color:${c.gauge};flex:1;white-space:nowrap}
.kv .v{font:400 12px/16px "Fragment Mono",monospace;text-align:right}
.kv .u{color:${c.gauge}}
.fold{display:flex;align-items:center;gap:4px;width:100%;height:32px;padding:0 12px 0 8px;margin-top:8px;border-top:1px solid ${c.hairline};color:${c.gauge};text-align:left}
.foot{display:flex;align-items:center;gap:8px;height:32px;padding:0 12px;border-top:1px solid ${c.hairline};margin-top:8px}
.rail{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);display:flex;border:1px solid ${c.hairline};background:${c.anvil}}
.rail .tool{color:${c.gauge}} .rail i{width:1px;margin:6px 0;background:${c.hairline}}
.rail .eb{letter-spacing:.12em}
.time{height:48px;flex:none;display:flex;background:${c.anvil};border-top:1px solid ${c.hairline};position:relative}
.time .cap{width:92px;flex:none;border-right:1px solid ${c.hairline};padding:9px 0 0 12px}
.way{position:relative;flex:1;display:flex;align-items:center;padding-left:12px;overflow:hidden}
.way::before{content:"";position:absolute;left:0;top:23px;height:1px;width:var(--way,40%);background:${c.etch}}
.st{position:relative;height:32px;min-width:32px;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 8px;margin-right:16px;background:${c.carbide};border:1px solid ${c.etch};border-radius:2px;white-space:nowrap}
.stop{position:relative;width:24px;height:47px;margin-left:-8px;color:${c.brass}}
.stop::before{content:"";position:absolute;left:11px;top:0;bottom:0;width:2px;background:currentColor}
.stop::after{content:"";position:absolute;left:6px;top:14px;width:12px;height:18px;border:2px solid currentColor;border-radius:2px;background:${c.anvil}}
`;
