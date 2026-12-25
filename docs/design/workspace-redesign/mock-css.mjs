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
.unit{display:flex;align-items:center;gap:8px;height:32px;padding:0 10px;border:1px solid ${c.etch};border-radius:2px;background:${c.carbide};font-size:13px;font-weight:600;color:${c.mist}}
.unit .dim{font-size:12px;font-weight:400}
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
.tree{padding:4px 0;overflow-y:auto;min-height:0;position:relative}
.row{position:relative;display:flex;align-items:center;height:24px;padding-right:8px;white-space:nowrap}
.row .tw{width:24px;height:24px;flex:none;display:flex;align-items:center;justify-content:center;color:${c.gauge}}
.row .ic{width:16px;margin-right:7px;color:${c.gauge}}
.row .nm{overflow:hidden;text-overflow:ellipsis}
.row .ct{margin-left:7px;color:${c.gauge};font:400 11px/1 "Fragment Mono",monospace}
.row .end{margin-left:auto;display:flex;align-items:center;color:${c.gauge}}
.row .pin{margin-right:0}
.row:has(.end button){padding-right:2px} .row:has(.end button) .pin{margin-right:4px}
.row.hidden .nm,.row.hidden .end button{color:${c.gauge}}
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
.st{position:relative;height:32px;min-width:32px;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 8px;margin-right:16px;background:${c.carbide};border:1px solid ${c.etch};border-radius:2px;white-space:nowrap}
.st::after,.mk::after{content:"";position:absolute;left:100%;top:50%;width:17px;height:1px;background:${c.etch}}
.mk::after{width:5px} .mk:last-child::after{width:15px}
.stop{position:relative;width:24px;height:47px;margin-left:-8px;color:${c.brass}}
.stop::before{content:"";position:absolute;left:11px;top:0;bottom:0;width:2px;background:currentColor}
.stop::after{content:"";position:absolute;left:6px;top:14px;width:12px;height:18px;border:2px solid currentColor;border-radius:2px;background:${c.anvil}}
.tree::-webkit-scrollbar{width:8px}
.tree::-webkit-scrollbar-track{background:${c.anvil};border-left:1px solid ${c.hairline}}
.tree::-webkit-scrollbar-thumb{background:${c.etch}}
.end .word1{font-size:11px;margin-right:2px}
.shared{display:flex;align-items:center;gap:3px;font:400 11px/1 "Fragment Mono",monospace}
.note{flex:none;display:flex;align-items:center;padding:4px 4px 4px 10px;border-bottom:1px solid ${c.hairline}}
.acts{display:flex;gap:6px;padding:10px 12px;flex-wrap:wrap}
.acts .btn{padding:0 10px}
.acts:last-child{padding-bottom:12px} .acts+.foot{margin-top:0}
.head+.kv{margin-top:8px}
.kv .link{margin-right:-8px}
.caption{padding:0 12px 6px;color:${c.flag}}
.way.many{align-items:flex-end;padding:0 0 3px 12px}
.run{position:relative;display:flex;gap:4px;margin-right:10px;padding-top:17px}
.run .rn{position:absolute;left:0;top:2px;font-size:10px;line-height:12px;color:${c.gauge};white-space:nowrap}
.run.named::before{content:"";position:absolute;left:0;right:0;top:16px;height:1px;background:${c.etch}}
.mk{position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;background:${c.carbide};border:1px solid ${c.etch};border-radius:2px;color:${c.mist}}
.mk.bad{border-color:${c.flag};color:${c.flag}} .mk.wait{border-style:dashed;color:${c.gauge}}
.many .stop{margin-left:-4px;margin-bottom:-3px}
.many .stop::after{top:20px}
.menu{position:absolute;z-index:5;width:232px;padding:4px 0;background:${c.anvil};border:1px solid ${c.etch};box-shadow:0 8px 24px ${c.carbide}}
.mi{display:flex;align-items:center;gap:8px;width:100%;min-height:28px;padding:4px 10px;text-align:left}
.mi>svg{color:${c.gauge}} .mi .ml{flex:1} .mi .ml>span{display:block} .mi .mn{font-size:11px;line-height:14px}
.mi.hot{background:${c.hairline}} .mi.danger{color:${c.flag}}
.menu .who{display:flex;align-items:center;gap:8px;min-height:28px;padding:2px 10px 4px;margin-bottom:4px;border-bottom:1px solid ${c.hairline};font-weight:600}
.who svg{color:${c.brass};flex:none} .who .dim{font-weight:400;margin-left:auto}
.mi[aria-disabled]{color:${c.gauge}} .ptr{position:absolute;z-index:7}
.sheets{position:absolute;left:12px;top:12px;display:flex;background:${c.anvil};border:1px solid ${c.hairline}}
.sheets button{height:32px;min-width:32px;padding:0 12px} .sheets [aria-selected=true]{box-shadow:inset 0 -2px 0 ${c.brass};font-weight:600}
.tip{position:absolute;z-index:6;padding:4px 8px;background:${c.anvil};border:1px solid ${c.etch};white-space:nowrap}
.scrim{position:absolute;inset:0;background:${c.carbide}B3;display:flex;align-items:center;justify-content:center;z-index:10}
.dialog{display:flex;flex-direction:column;background:${c.anvil};border:1px solid ${c.etch};box-shadow:0 12px 40px ${c.carbide}}
.dh{display:flex;align-items:center;gap:12px;height:48px;flex:none;padding:0 8px 0 20px;border-bottom:1px solid ${c.hairline}}
.dh h1{font:600 16px/20px "Hanken Grotesk",sans-serif}
.db{display:flex;flex:1;min-height:0}
nav{width:168px;flex:none;border-right:1px solid ${c.hairline};padding:8px 0}
nav button{display:block;width:100%;height:32px;padding:0 20px;text-align:left;color:${c.gauge}}
nav button[aria-current]{color:${c.mist};font-weight:600;background:${c.carbide};box-shadow:inset 2px 0 0 ${c.brass}}
.dc{flex:1;min-width:0;padding:8px 20px 20px}
.dc h3{font:600 12px/16px "Hanken Grotesk",sans-serif;padding:14px 0 6px;border-bottom:1px solid ${c.hairline}}
.line{display:flex;align-items:center;gap:24px;min-height:44px;padding:6px 0;border-bottom:1px solid ${c.hairline}80}
.line .lt{flex:1}
.seg{display:flex;border:1px solid ${c.etch};border-radius:2px}
.seg button{height:28px;min-width:76px;padding:0 10px;color:${c.gauge}}
.kv .drop{height:28px;margin:2px 0}
.kv .seg button{height:24px;min-width:0;padding:0 8px}
.seg button+button{border-left:1px solid ${c.hairline}}
.seg button[aria-checked=true]{color:${c.mist};background:${c.carbide};box-shadow:inset 0 -2px 0 ${c.brass}}
.drop{display:flex;align-items:center;justify-content:space-between;gap:10px;height:32px;min-width:120px;padding:0 10px;background:${c.carbide};border:1px solid ${c.etch};border-radius:2px}
.sw{width:40px;height:24px;flex:none;border:1px solid ${c.etch};border-radius:9999px;background:${c.carbide};padding:3px;display:flex}
.sw span{width:16px;height:16px;border-radius:9999px;background:${c.gauge}}
.sw[aria-checked=true]{justify-content:flex-end;border-color:${c.brass}} .sw[aria-checked=true] span{background:${c.brass}}
.addon{display:flex;gap:20px;padding:14px 0;border-bottom:1px solid ${c.hairline}80}
.addon>div{flex:1} .addon h4{font:600 14px/20px "Hanken Grotesk",sans-serif}
.addon p{max-width:440px}
.addon ul{margin:6px 0 0;list-style:none;color:${c.gauge}} .addon li{padding:1px 0 1px 14px;text-indent:-14px}
.addon li::before{content:"+";display:inline-block;width:14px;text-indent:0}
.ball.wood{background:radial-gradient(circle at 34% 28%,#fff 0,#d9b98c 26%,#9a7748 62%,#3a2c1b 92%)}
`;
