import type { Locale } from "@/libs/i18n/locales";

const english = {
  language: "Language",
  cancel: "Cancel",
  close: "Close",
  metadata: {
    title: "Gamebox | Build 3D games with AI",
    description:
      "Describe a game and watch it come to life. Gamebox is an AI game builder that plans and writes a playable three.js game from your description.",
  },
  home: {
    title: "What should we build today?",
    description:
      "Build your own racers, shooters, puzzles and whole worlds using your own words. If you can describe it, you can play it.",
    prompt: "Describe the game you want to build…",
  },
  sidebar: {
    title: "Sidebar",
    description: "Find your games and workspace settings.",
    toggle: "Toggle sidebar",
    newGame: "New game",
    recents: "Recents",
    empty: "Your games will live here.",
    credits: "Credits",
  },
  chat: {
    prompt: "Ask for a change…",
    input: "Game message",
    answerAbove: "Pick an answer above…",
    send: "Send message",
    stop: "Stop generating",
    scrollToEnd: "Scroll to the latest message",
    outOfCredits: "Out of credits",
    creditNotice: "This workspace is out of credits. Add more to continue building.",
    openBilling: "Open billing",
    turnFailed: "That turn didn't finish",
    toolFailed: "Failed",
    tools: {
      read_file: { active: "Reading", done: "Read" },
      write_file: { active: "Writing", done: "Wrote" },
      replace_text: { active: "Editing", done: "Edited" },
      list_files: { active: "Listing files", done: "Listed files" },
      delete_file: { active: "Deleting", done: "Deleted" },
      ask_player: { active: "Asking", done: "Asked" },
    },
    working: { active: "Working", done: "Ran tool" },
    question: "A question",
    questions: {
      loop: "A question about the core loop",
      goal: "A question about the goal",
      challenge: "A question about the challenge",
      controls: "A question about the controls",
      world: "A question about the world",
      look: "A question about the look",
      feel: "A question about how the game should feel",
    },
    chooseAnswer: "Choose an answer to continue.",
    buildThis: "Build this",
    unanswered: "Left unanswered",
  },
  gameMenu: {
    options: "Options for {title}",
    rename: "Rename",
    renameTitle: "Rename game",
    renameDescription: "This updates the display name in the sidebar and above the chat.",
    name: "Name",
    save: "Save",
    renameError: "That name could not be saved. Try again.",
    delete: "Delete",
    deleteTitle: "Delete “{title}”?",
    deleteDescription: "This permanently deletes the conversation and the game files.",
    deleteError: "This game could not be deleted. Try again.",
  },
  preview: {
    title: "Game preview",
    resize: "Resize chat and preview",
    starting: "Starting preview…",
    notFound: "Game not found",
    notReady: "The game preview will appear here when it is ready.",
    unavailable: "Preview is unavailable",
  },
  billing: {
    title: "Billing",
    external: "Your configured model provider handles model costs.",
    available: "Available credits",
    creditDetails:
      "Credits cover building and revising games. A build in progress can finish even if your balance drops below zero. Add credits to start the next build.",
    plan: "Keep the studio running",
    planDetails: "Builder adds $10.00 in credits every month. Unused credits roll over.",
  },
  notFound: {
    title: "Page not found",
    home: "Return to Gamebox",
  },
  suggestions: {
    voxelSurvival: {
      label: "Voxel survival",
      prompt:
        "A first-person voxel survival game on an island of chunky cube terrain — grass, stone, sand, water — that generates differently every run. I can mine any block by holding the mouse and place blocks from a hotbar I select with the number keys. Day turns to night on a few-minute cycle, and once it is dark, cube-headed creatures spawn away from light and come for me. Show health and the current block in a small HUD. Surviving three nights wins; losing all my health ends the run.",
    },
    inkSamurai: {
      label: "Ink samurai duel",
      prompt:
        "A one-on-one samurai duel rendered like wet ink on rice paper: white background, black silhouettes, hard brush-stroke edges, a single red sun behind us. Side-on view of two fighters. I attack, and — the important part — I parry with precise timing: a parry in the instant before a blow lands staggers my opponent and opens them up, while a mistimed one leaves me exposed. Two hits end a duel either way, so rounds are short and tense. Splash ink across the screen on every hit. Best of five wins the match.",
    },
    comicShooter: {
      label: "Comic-book firefight",
      prompt:
        "A third-person shooter that looks like a comic book page: flat cel-shaded colours, thick black outlines on everything, halftone dots in the shadows. I move and shoot through a city rooftop arena while waves of enemies close in. Every hit punches out a hand-lettered POW or BAM sound-effect word that pops, tilts and fades. Waves get bigger and faster; the HUD shows my health and the wave number. Dying ends the run and shows how far I got.",
    },
    flightMission: {
      label: "Realistic battlefield",
      prompt:
        "A grounded military flight mission over a wide battlefield valley at dawn — haze, long shadows, muted greens and greys, no cartoon colours. I fly a jet in third person: pitch and roll with the mouse, throttle on the keyboard. Anti-air guns on the ridges track me and I have to stay low and fast to survive them. Give me a proper cockpit-style HUD with altitude, speed and a target marker. Destroy the four convoy targets to win; taking too much fire or hitting the ground ends the mission.",
    },
    arenaShooter: {
      label: "Fight-first shooter",
      prompt:
        "An arena shooter that rewards pushing forward instead of hiding. I have a gun and a melee attack, and my health only refills when I finish a stunned enemy up close — so backing off to heal is never an option. Enemies stagger and glow when they are low, which is my cue to close the distance. Fast movement, no cover mechanic, aggressive tempo. Bold saturated colours and an industrial arena. Clear five waves to win.",
    },
    jungleDrive: {
      label: "Jungle expedition drive",
      prompt:
        "A driving game through dense jungle in a beat-up expedition truck. Third person, behind the truck, on a muddy track winding between huge trees with light breaking through the canopy. The suspension should feel it — the truck leans in corners and bottoms out over roots and ruts. Mud slows me, puddles throw spray. Checkpoints along the route each add time to the clock. Reach the ruins at the end of the trail before the clock runs out.",
    },
    kingdomPlatformer: {
      label: "Sunny kingdom platformer",
      prompt:
        "A cheerful 3D platformer in a bright storybook kingdom: rolling green hills, candy-coloured castle towers, a big blue sky with fat clouds. I control a round little hero in third person who runs, jumps and double-jumps between floating platforms, bouncing mushrooms and moving lifts. Scatter coins along the route to show me where to go, and put a few wandering enemies I can bounce off the top of. Collect every coin and reach the castle gate to win; falling off drops me back at the last platform I stood on.",
    },
  },
};

export type Messages = typeof english;

export const messages = {
  "en-US": english,
  "zh-CN": {
    language: "语言",
    cancel: "取消",
    close: "关闭",
    metadata: {
      title: "Gamebox | 用 AI 制作 3D 游戏",
      description: "描述你想做的游戏，Gamebox 会制作一个能在浏览器里试玩的 3D 版本。",
    },
    home: {
      title: "今天想做什么游戏？",
      description: "描述你想做的赛车、解谜关卡或游戏世界，然后在浏览器里试玩。",
      prompt: "描述你想做的游戏…",
    },
    sidebar: {
      title: "侧边栏",
      description: "查找游戏和工作区设置。",
      toggle: "展开或收起侧边栏",
      newGame: "新建游戏",
      recents: "最近的游戏",
      empty: "你创建的游戏会显示在这里。",
      credits: "额度",
    },
    chat: {
      prompt: "说说你想怎么改…",
      input: "游戏对话消息",
      answerAbove: "请先回答上方的问题…",
      send: "发送消息",
      stop: "停止生成",
      scrollToEnd: "滚动到最新消息",
      outOfCredits: "额度已用完",
      creditNotice: "此工作区的额度已用完，补充额度后可以继续制作游戏。",
      openBilling: "前往账单页面",
      turnFailed: "本轮生成未完成",
      toolFailed: "失败",
      tools: {
        read_file: { active: "正在读取", done: "已读取" },
        write_file: { active: "正在写入", done: "已写入" },
        replace_text: { active: "正在编辑", done: "已编辑" },
        list_files: { active: "正在列出文件", done: "已列出文件" },
        delete_file: { active: "正在删除", done: "已删除" },
        ask_player: { active: "正在提问", done: "已提问" },
      },
      working: { active: "正在执行", done: "已执行工具" },
      question: "需要确认的问题",
      questions: {
        loop: "关于核心玩法的问题",
        goal: "关于游戏目标的问题",
        challenge: "关于游戏挑战的问题",
        controls: "关于操控方式的问题",
        world: "关于游戏世界的问题",
        look: "关于美术风格的问题",
        feel: "关于游玩手感的问题",
      },
      chooseAnswer: "选一个答案后继续。",
      buildThis: "按这个方案制作",
      unanswered: "未回答",
    },
    gameMenu: {
      options: "「{title}」的操作菜单",
      rename: "重命名",
      renameTitle: "重命名游戏",
      renameDescription: "此操作会更新侧边栏和对话上方显示的游戏名。",
      name: "名称",
      save: "保存",
      renameError: "保存名称失败，请重试。",
      delete: "删除",
      deleteTitle: "要删除「{title}」吗？",
      deleteDescription: "对话记录和游戏文件会一并永久删除。",
      deleteError: "删除游戏失败，请重试。",
    },
    preview: {
      title: "游戏预览",
      resize: "调整对话和预览的宽度",
      starting: "正在启动预览…",
      notFound: "找不到游戏",
      notReady: "游戏准备好后，会在这里显示预览。",
      unavailable: "暂时无法加载预览",
    },
    billing: {
      title: "账单",
      external: "模型费用由你配置的服务商结算。",
      available: "可用额度",
      creditDetails: "制作和修改游戏会消耗额度。即使余额低于零，当前任务也可以完成。补充额度后可开始下一次制作。",
      plan: "Builder 套餐",
      planDetails: "Builder 每月增加 10 美元的额度，未用完的额度会结转。",
    },
    notFound: {
      title: "找不到页面",
      home: "返回 Gamebox",
    },
    suggestions: {
      voxelSurvival: {
        label: "方块生存",
        prompt:
          "做一个第一人称方块生存游戏。每局生成一座不同的岛，地形由草地、石头、沙子和水组成。我可以长按鼠标挖方块，用数字键选择快捷栏里的方块并放置。昼夜每隔几分钟交替，入夜后方头怪物在远离光源的地方出现并追我。界面上显示生命值和当前方块。撑过三个夜晚就获胜，生命耗尽就结束。",
      },
      inkSamurai: {
        label: "水墨武士对决",
        prompt:
          "做一个侧视的一对一武士对决。画面像刚画在宣纸上，有白底、黑色剪影、干脆的笔锋和一轮红日。我可以出招，也能在对手的攻击命中前一瞬格挡。格挡成功会让对手失去平衡，时机错了我就会露出破绽。谁挨两击谁输，每次命中都溅出墨迹，五局三胜。",
      },
      comicShooter: {
        label: "漫画屋顶射击",
        prompt:
          "做一个像漫画的第三人称射击游戏，使用平涂色块、粗黑描边和网点阴影。我在城市屋顶移动和射击，敌人一波波靠近。每次命中都弹出手绘的 POW 或 BAM 拟声字，文字会倾斜后淡出。敌人每波变得更多、更快。界面显示生命值和波数，游戏结束时显示打到了第几波。",
      },
      flightMission: {
        label: "写实空战",
        prompt:
          "做一个写实风格的飞行任务。我驾驶喷气机飞过拂晓的山谷，场景有薄雾、长阴影和低饱和的灰绿色。使用第三人称视角，鼠标控制机身俯仰和翻滚，键盘调节油门。山脊上的防空火力会追踪我，我要低空高速穿过山谷。飞行 HUD 显示高度、速度和目标。击中四辆目标车辆就获胜，承受过多伤害或撞地就失败。",
      },
      arenaShooter: {
        label: "冲锋竞技场",
        prompt:
          "做一个鼓励向前冲的竞技场射击游戏。我可以开枪和近战，只有靠近并击倒已经晕眩的敌人才能回血。敌人快被打倒时会踉跄并发光，提醒我冲上去。角色移动要快，游戏没有掩体机制。竞技场用工业风场景和高饱和色彩，清完五波敌人就获胜。",
      },
      jungleDrive: {
        label: "丛林越野",
        prompt:
          "做一个驾驶旧探险卡车穿越密林的游戏，镜头跟在车后。泥路在高大的树之间蜿蜒，光从树冠间照下来。卡车转弯时会侧倾，碾过树根和车辙时会颠簸，泥地会减速，水洼会溅水。沿途每经过一个检查点就延长倒计时，赶在时间耗尽前抵达遗迹就获胜。",
      },
      kingdomPlatformer: {
        label: "童话王国跳台",
        prompt:
          "做一个明亮的 3D 平台跳跃游戏。童话王国里有绿色丘陵、糖果色城堡和白云。我用第三人称操控圆滚滚的小英雄，可以跑步、跳跃和二段跳，利用会弹跳的蘑菇和移动升降台穿过浮空平台。在路线中放金币和几只可以踩头反弹的敌人。收齐金币并到达城堡大门就获胜，掉下去会回到上次站稳的平台。",
      },
    },
  },
  "zh-TW": {
    language: "語言",
    cancel: "取消",
    close: "關閉",
    metadata: {
      title: "Gamebox | 用 AI 製作 3D 遊戲",
      description: "描述你想做的遊戲，Gamebox 會做出能在瀏覽器裡試玩的 3D 版本。",
    },
    home: {
      title: "今天想做什麼遊戲？",
      description: "描述你想做的賽車、解謎關卡或遊戲世界，然後在瀏覽器裡試玩。",
      prompt: "描述你想做的遊戲…",
    },
    sidebar: {
      title: "側邊欄",
      description: "查看遊戲和工作區設定。",
      toggle: "展開或收合側邊欄",
      newGame: "新增遊戲",
      recents: "最近的遊戲",
      empty: "你建立的遊戲會顯示在這裡。",
      credits: "額度",
    },
    chat: {
      prompt: "說說你想怎麼改…",
      input: "遊戲對話訊息",
      answerAbove: "請先回答上方的問題…",
      send: "傳送訊息",
      stop: "停止生成",
      scrollToEnd: "捲動到最新訊息",
      outOfCredits: "額度已用完",
      creditNotice: "此工作區的額度已用完，補充額度後就能繼續製作遊戲。",
      openBilling: "前往帳單頁面",
      turnFailed: "這一輪沒有生成完畢",
      toolFailed: "失敗",
      tools: {
        read_file: { active: "正在讀取", done: "已讀取" },
        write_file: { active: "正在寫入", done: "已寫入" },
        replace_text: { active: "正在編輯", done: "已編輯" },
        list_files: { active: "正在列出檔案", done: "已列出檔案" },
        delete_file: { active: "正在刪除", done: "已刪除" },
        ask_player: { active: "正在提問", done: "已提問" },
      },
      working: { active: "正在執行", done: "已執行工具" },
      question: "需要確認的問題",
      questions: {
        loop: "關於核心玩法的問題",
        goal: "關於遊戲目標的問題",
        challenge: "關於遊戲挑戰的問題",
        controls: "關於操控方式的問題",
        world: "關於遊戲世界的問題",
        look: "關於美術風格的問題",
        feel: "關於遊玩手感的問題",
      },
      chooseAnswer: "請先選一個答案。",
      buildThis: "照這個方案做",
      unanswered: "未回答",
    },
    gameMenu: {
      options: "「{title}」的操作選單",
      rename: "重新命名",
      renameTitle: "重新命名遊戲",
      renameDescription: "這會更新側邊欄和對話上方顯示的遊戲名稱。",
      name: "名稱",
      save: "儲存",
      renameError: "無法儲存名稱，請再試一次。",
      delete: "刪除",
      deleteTitle: "要刪除「{title}」嗎？",
      deleteDescription: "對話紀錄和遊戲檔案會一併永久刪除。",
      deleteError: "無法刪除遊戲，請再試一次。",
    },
    preview: {
      title: "遊戲預覽",
      resize: "調整對話與預覽的寬度",
      starting: "正在啟動預覽…",
      notFound: "找不到遊戲",
      notReady: "遊戲準備好後，這裡會顯示預覽。",
      unavailable: "暫時無法載入預覽",
    },
    billing: {
      title: "帳單",
      external: "模型費用由你設定的服務商收取。",
      available: "可用額度",
      creditDetails: "製作和修改遊戲會消耗額度。即使餘額低於零，目前的任務仍可完成。補充額度後就能開始下一次製作。",
      plan: "Builder 方案",
      planDetails: "Builder 每月增加 10 美元的額度，沒用完的額度會保留到下個月。",
    },
    notFound: {
      title: "找不到頁面",
      home: "返回 Gamebox",
    },
    suggestions: {
      voxelSurvival: {
        label: "方塊生存",
        prompt:
          "做一個第一人稱方塊生存遊戲。每局生成一座不同的島，地形由草地、石頭、沙子和水組成。我可以按住滑鼠挖方塊，用數字鍵選擇快捷列裡的方塊並放置。晝夜每隔幾分鐘交替，入夜後方頭怪物會在遠離光源的地方出現並追我。畫面上顯示血量和目前的方塊。撐過三個晚上就獲勝，血量歸零就結束。",
      },
      inkSamurai: {
        label: "水墨武士對決",
        prompt:
          "做一個側視的一對一武士對決。畫面像剛畫在宣紙上，有白底、黑色剪影、俐落的筆鋒和一輪紅日。我可以出招，也能在對手的攻擊命中前一瞬格擋。格擋成功會讓對手失去平衡，抓錯時機我就會露出破綻。誰挨兩擊誰輸，每次命中都濺出墨跡，五局三勝。",
      },
      comicShooter: {
        label: "漫畫屋頂射擊",
        prompt:
          "做一個像漫畫的第三人稱射擊遊戲，使用平塗色塊、粗黑描邊和網點陰影。我在城市屋頂移動和射擊，敵人一波波靠近。每次命中都跳出手寫的 POW 或 BAM 狀聲字，文字會傾斜再淡出。敵人每波變得更多、更快。畫面顯示血量和波數，遊戲結束時顯示打到第幾波。",
      },
      flightMission: {
        label: "寫實空戰",
        prompt:
          "做一個寫實風格的飛行任務。我駕駛噴射機飛過拂曉的山谷，場景有薄霧、長影子和低飽和的灰綠色。使用第三人稱視角，滑鼠控制機身俯仰和翻滾，鍵盤調整油門。山脊上的防空火力會追蹤我，我要低空高速穿過山谷。飛行 HUD 顯示高度、速度和目標。擊中四輛目標車輛就獲勝，承受太多傷害或撞地就失敗。",
      },
      arenaShooter: {
        label: "衝鋒競技場",
        prompt:
          "做一個鼓勵往前衝的競技場射擊遊戲。我可以開槍和近戰，只有靠近並擊倒已經暈眩的敵人才能回血。敵人快被打倒時會踉蹌並發光，提醒我衝上去。角色移動要快，遊戲沒有掩體機制。競技場用工業風場景和高飽和色彩，打完五波敵人就獲勝。",
      },
      jungleDrive: {
        label: "叢林越野",
        prompt:
          "做一個開著老舊探險卡車穿越密林的遊戲，鏡頭跟在車後。泥路在高大的樹之間蜿蜒，光從樹冠灑下來。卡車轉彎時會側傾，壓過樹根和車轍時會顛簸，泥地會減速，水窪會濺水。沿途每經過一個檢查點就延長倒數時間，趕在時間耗盡前抵達遺跡就獲勝。",
      },
      kingdomPlatformer: {
        label: "童話王國跳台",
        prompt:
          "做一個明亮的 3D 平台跳躍遊戲。童話王國裡有綠色丘陵、糖果色城堡和白雲。我用第三人稱操控圓滾滾的小英雄，可以跑步、跳躍和二段跳，利用會彈跳的蘑菇和移動升降台越過浮空平台。在路線上放金幣和幾隻可以踩頭反彈的敵人。收齊金幣並到達城堡大門就獲勝，掉下去會回到上次站穩的平台。",
      },
    },
  },
} satisfies Record<Locale, Messages>;
