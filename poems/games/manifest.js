/* Poem-game catalog + 进化伙伴 companion data. Fetched eagerly at page boot
 * (classic script, works on file:// too) — unlike per-game files, this one
 * can't be lazy: the companion chip in the header renders on every page
 * view, not just inside a game. One entry per game; the implementation
 * lives in poems/games/<id>.js and registers itself via PoemGames.register.
 * See DESIGN.md in this folder for the plug-in contract and the companion's
 * design rationale. */
window.PoemGames.define([
  {
    id: "puzzle",
    icon: "🧩",
    zh: "补全诗句",
    en: "Complete the Poem",
    desc: "把字和词放回诗中的正确位置（最多检查 5 次）"
  }
]);

window.PoemGames.defineCompanion({
  evoStep: 5,
  iconBase: "poems/twemoji/",
  /* one form per evoStep total ⭐; kid-intuitive power ladder, not strict
     taxonomy — see the LINEAGE comment in poems.html for the full rationale.
     tw = Twemoji codepoint filename (poems/twemoji/<tw>.svg); e = native-emoji
     alt-text fallback only. */
  lineage: [
    {tw:"1f9a0",e:"🦠",zh:"细菌",en:"Bacteria",fact:"地球上最早的生命，至今仍无处不在。"},
    {tw:"1f33f",e:"🌿",zh:"水草",en:"Waterweed",fact:"在水里静静生长，靠阳光生长，也给小动物藏身。"},
    {tw:"1f9fd",e:"🧽",zh:"海绵",en:"Sponge",fact:"最简单的动物，没有器官也能活。"},
    {tw:"1fab8",e:"🪸",zh:"珊瑚",en:"Coral",fact:"小小珊瑚虫一起建起巨大的礁石。"},
    {tw:"1fabc",e:"🪼",zh:"水母",en:"Jellyfish",fact:"会发光会蜇人，随海流漂来漂去。"},
    {tw:"2b50",e:"⭐",zh:"海星",en:"Starfish",fact:"五个胳膊，断了还能长回来。"},
    {tw:"1f40c",e:"🐌",zh:"蜗牛",en:"Snail",fact:"背着一个能躲进去的硬壳。"},
    {tw:"1f990",e:"🦐",zh:"虾",en:"Shrimp",fact:"身体分节，游得比蜗牛快多了。"},
    {tw:"1f980",e:"🦀",zh:"螃蟹",en:"Crab",fact:"长出了两只厉害的大钳子。"},
    {tw:"1f99e",e:"🦞",zh:"龙虾",en:"Lobster",fact:"钳子更大，壳更硬，是虾蟹里的大块头。"},
    {tw:"1f419",e:"🐙",zh:"章鱼",en:"Octopus",fact:"八条腕，聪明又会变色躲藏。"},
    {tw:"1f991",e:"🦑",zh:"大王乌贼",en:"Giant Squid",fact:"传说中的深海巨怪，眼睛比篮球还大。"},
    {tw:"1f41f",e:"🐟",zh:"小鱼",en:"Small Fish",fact:"第一种真正的鱼，有鳍有鳞。"},
    {tw:"1f420",e:"🐠",zh:"金鱼",en:"Goldfish",fact:"颜色鲜艳，是最受欢迎的观赏鱼。"},
    {tw:"1f421",e:"🐡",zh:"河豚",en:"Pufferfish",fact:"遇到危险，瞬间鼓成一个大刺球。"},
    {tw:"1f42c",e:"🐬",zh:"海豚",en:"Dolphin",fact:"聪明伶俐，是海洋里的游泳健将。"},
    {tw:"1f988",e:"🦈",zh:"鲨鱼",en:"Shark",fact:"海洋里最凶猛的顶级猎手。"},
    {tw:"1f438",e:"🐸",zh:"青蛙",en:"Frog",fact:"长出四条腿，第一次跳上岸。"},
    {tw:"1f98e",e:"🦎",zh:"蜥蜴",en:"Lizard",fact:"四脚爬行，皮肤长满细小鳞片。"},
    {tw:"1f422",e:"🐢",zh:"乌龟",en:"Turtle",fact:"背着一座能躲进去的房子。"},
    {tw:"1f40d",e:"🐍",zh:"蛇",en:"Snake",fact:"没有腿，也能滑行自如。"},
    {tw:"1f40a",e:"🐊",zh:"鳄鱼",en:"Crocodile",fact:"披着铠甲，咬合力惊人。"},
    {tw:"1f995",e:"🦕",zh:"恐龙",en:"Dinosaur",fact:"曾经统治大地的庞然大物。"},
    {tw:"1f996",e:"🦖",zh:"霸王龙",en:"T. rex",fact:"最出名的顶级掠食恐龙。"},
    {tw:"1f426",e:"🐦",zh:"麻雀",en:"Sparrow",fact:"小小的鸟，第一次飞上天空。"},
    {tw:"1f989",e:"🦉",zh:"猫头鹰",en:"Owl",fact:"夜里视力超群的聪明猎手。"},
    {tw:"1f985",e:"🦅",zh:"老鹰",en:"Eagle",fact:"飞得最高，抓得最准的猛禽。"},
    {tw:"1f430",e:"🐰",zh:"兔子",en:"Rabbit",fact:"蹦蹦跳跳，耳朵长长很机警。"},
    {tw:"1f431",e:"🐱",zh:"猫",en:"Cat",fact:"家家户户都爱的敏捷小猎手。"},
    {tw:"1f436",e:"🐶",zh:"狗",en:"Dog",fact:"人类最忠诚的伙伴。"},
    {tw:"1f412",e:"🐒",zh:"猴子",en:"Monkey",fact:"聪明灵活，会用手抓东西。"},
    {tw:"1f434",e:"🐴",zh:"马",en:"Horse",fact:"跑得快、力气大，能驮能拉。"},
    {tw:"1f43a",e:"🐺",zh:"狼",en:"Wolf",fact:"成群捕猎的野外猛兽。"},
    {tw:"1f43c",e:"🐼",zh:"熊猫",en:"Panda",fact:"憨态可掬，中国的国宝。"},
    {tw:"1f43b",e:"🐻",zh:"熊",en:"Bear",fact:"体型庞大，力气惊人。"},
    {tw:"1f42f",e:"🐯",zh:"老虎",en:"Tiger",fact:"独来独往的森林之王候选。"},
    {tw:"1f981",e:"🦁",zh:"狮子",en:"Lion",fact:"百兽之王，草原霸主。"},
    {tw:"1f418",e:"🐘",zh:"大象",en:"Elephant",fact:"陆地上现存最大的动物。"},
    {tw:"1f984",e:"🦄",zh:"麒麟",en:"Qilin",fact:"传说中的祥瑞神兽，比真实动物更强大。"},
    {tw:"1f409",e:"🐉",zh:"龙",en:"Dragon",fact:"集齐星辰之力的终极形态！"}
  ],
  cheers: ["太棒了！","真厉害！","答对啦！","就是这样！"],
  worries: ["别灰心，再想想～","加油，你可以的！","再试一次！"]
});
