(() => {
  const $ = (s) => document.querySelector(s);
  const home = $("#home"), chat = $("#chat");
  const msgs = $("#msgs"), input = $("#input"), btnSend = $("#btnSend");
  const statusMain = $("#statusMain"), statusSub = $("#statusSub");
  const gamePanel = $("#gamePanel"), gameMenu = $("#gameMenu");

  let ws = null, pingTimer = null;
  let connected = false;      // matched with a stranger
  let searching = false;
  let typingTimeout = null, lastTypingSent = 0;
  let game = null;            // { g, mark, turn, board, over }

  // device id (used only for report-bans)
  let dev = localStorage.getItem("dev");
  if (!dev) {
    dev = crypto.randomUUID();
    localStorage.setItem("dev", dev);
  }

  // ---------- UI helpers ----------
  function toast(text) {
    const t = $("#toast");
    t.textContent = text;
    t.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add("hidden"), 2800);
  }
  function addMsg(text, who) {
    const d = document.createElement("div");
    d.className = "m " + who;
    d.textContent = text;
    msgs.appendChild(d);
    msgs.scrollTop = msgs.scrollHeight;
    return d;
  }
  const sys = (t) => addMsg(t, "sys");
  function setStatus(main, sub = "") {
    statusMain.textContent = main;
    statusSub.textContent = sub;
  }
  function setChatEnabled(on) {
    input.disabled = !on;
    btnSend.disabled = !on;
    $("#btnGames").disabled = !on;
    if (on) input.focus();
  }
  function show(screen) {
    home.classList.toggle("hidden", screen !== "home");
    chat.classList.toggle("hidden", screen !== "chat");
  }

  // ---------- socket ----------
  function send(o) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(o));
  }

  function connect() {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/ws`);
      let opened = false;
      ws.onopen = () => {
        opened = true;
        send({ t: "hello", dev, adult: true });
      };
      ws.onmessage = (e) => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === "ready") {
          clearInterval(pingTimer);
          pingTimer = setInterval(() => send({ t: "ping" }), 25000);
          resolve();
        }
        handle(m);
      };
      ws.onclose = () => {
        clearInterval(pingTimer);
        if (!opened) return reject(new Error("closed"));
        if (!home.classList.contains("hidden")) return;
        connected = false; searching = false;
        setChatEnabled(false);
        resetGame();
        setStatus("انقطع الاتصال", "اضغط تخطّى لإعادة المحاولة");
        sys("انقطع الاتصال بالسيرفر.");
      };
      ws.onerror = () => {};
    });
  }

  async function ensureConnected() {
    if (ws && ws.readyState === 1) return true;
    setStatus("جاري الاتصال...");
    try {
      await connect();
      return true;
    } catch {
      toast("ما قدرنا نتصل. تأكد من الإنترنت وحاول مرة ثانية.");
      return false;
    }
  }

  async function startSearch(clear) {
    if (clear) msgs.innerHTML = "";
    resetGame();
    connected = false;
    setChatEnabled(false);
    setStatus("جاري الاتصال...");
    if (!(await ensureConnected())) {
      setStatus("ما في اتصال", "اضغط تخطّى لإعادة المحاولة");
      return;
    }
    searching = true;
    setStatus("نبحث لك عن شخص...", "");
    send({ t: "find" });
  }

  // ---------- incoming ----------
  function handle(m) {
    switch (m.t) {
      case "ready":
      case "pong":
        if (m.n) $("#onlineHome").textContent = `${m.n} متصل الآن`;
        break;
      case "searching":
        setStatus("نبحث لك عن شخص...", m.n > 1 ? `${m.n} متصل الآن` : "انتظر شوي، ما في أحد متاح الآن");
        break;
      case "matched":
        searching = false; connected = true;
        msgs.innerHTML = "";
        resetGame();
        setStatus("متصل بغريب 👋", "قله مرحبا");
        sys("تم الاتصال بغريب ليبي. لا تشارك معلوماتك الشخصية.");
        setChatEnabled(true);
        break;
      case "msg":
        hideTyping();
        addMsg(m.text, "them");
        break;
      case "typing":
        showTyping();
        break;
      case "left":
        connected = false;
        hideTyping();
        setChatEnabled(false);
        resetGame();
        setStatus("الغريب غادر", "اضغط تخطّى للتالي");
        sys("الغريب غادر المحادثة.");
        break;
      case "notice":
        toast(m.text);
        break;
      case "reported":
        toast("تم الإبلاغ. شكراً. نبحث لك عن شخص ثاني.");
        msgs.innerHTML = "";
        resetGame();
        connected = false; searching = true;
        setChatEnabled(false);
        setStatus("نبحث لك عن شخص...");
        break;
      case "banned":
        alert("تم إيقاف جهازك مؤقتاً (24 ساعة) بسبب بلاغات متعددة.");
        goHome();
        break;
      case "error":
        toast(m.text);
        break;
      case "game":
        onGame(m);
        break;
      case "rps_ready":
        if (game && game.g === "rps") {
          const t = gamePanel.querySelector(".title");
          if (t) t.textContent = "الغريب اختار. دورك!";
        }
        break;
      case "rps_result":
        onRpsResult(m);
        break;
    }
  }

  // ---------- typing indicator ----------
  function showTyping() {
    $("#typing").classList.remove("hidden");
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(hideTyping, 3000);
  }
  function hideTyping() {
    $("#typing").classList.add("hidden");
  }

  // ---------- home / navigation ----------
  const adult = $("#adult"), start = $("#start");
  adult.checked = localStorage.getItem("adult") === "1";
  start.disabled = !adult.checked;
  adult.addEventListener("change", () => {
    start.disabled = !adult.checked;
    localStorage.setItem("adult", adult.checked ? "1" : "0");
  });
  start.addEventListener("click", () => {
    if (!adult.checked) return;
    show("chat");
    startSearch(true);
  });

  function goHome() {
    try { if (ws) { send({ t: "stop" }); ws.close(); } } catch {}
    ws = null;
    connected = false; searching = false;
    resetGame();
    show("home");
  }

  $("#btnStop").addEventListener("click", goHome);
  $("#btnSkip").addEventListener("click", () => {
    if (ws && ws.readyState === 1) {
      msgs.innerHTML = "";
      resetGame();
      connected = false; searching = true;
      setChatEnabled(false);
      setStatus("نبحث لك عن شخص...");
      send({ t: "skip" });
    } else {
      startSearch(true);
    }
  });
  $("#btnReport").addEventListener("click", () => {
    if (!connected) return toast("ما في أحد تبلغ عنه الآن.");
    if (confirm("تبي تبلغ عن هذا الشخص وتنتقل لشخص ثاني؟")) send({ t: "report" });
  });

  // ---------- composer ----------
  $("#composer").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !connected) return;
    send({ t: "msg", text });
    addMsg(text, "me");
    input.value = "";
  });
  input.addEventListener("input", () => {
    const now = Date.now();
    if (connected && now - lastTypingSent > 2000) {
      lastTypingSent = now;
      send({ t: "typing" });
    }
  });

  // ---------- games menu ----------
  $("#btnGames").addEventListener("click", (e) => {
    e.stopPropagation();
    gameMenu.classList.toggle("hidden");
  });
  document.addEventListener("click", () => gameMenu.classList.add("hidden"));
  gameMenu.querySelectorAll("button").forEach((b) =>
    b.addEventListener("click", () => {
      if (!connected) return;
      const g = b.dataset.game;
      send({ t: "game", g, ev: "invite" });
      game = { g, role: "inviter", waiting: true };
      renderGame();
      sys(`أرسلت دعوة للعب ${g === "ttt" ? "إكس-أو" : "حجر ورقة مقص"}...`);
    })
  );

  // ---------- game logic ----------
  const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  const EMO = { r: "✊", p: "✋", s: "✌️" };

  function resetGame() {
    game = null;
    gamePanel.classList.add("hidden");
    gamePanel.innerHTML = "";
  }

  function winnerOf(board) {
    for (const l of LINES) {
      const [a, b, c] = l;
      if (board[a] && board[a] === board[b] && board[a] === board[c]) return { mark: board[a], line: l };
    }
    return null;
  }

  function onGame(m) {
    if (m.ev === "invite") {
      game = { g: m.g, role: "invitee", pending: true };
      renderGame();
    } else if (m.ev === "accept") {
      if (!game || game.g !== m.g) return;
      startGame(m.g, game.role === "inviter");
    } else if (m.ev === "decline") {
      sys("الغريب رفض اللعب.");
      resetGame();
    } else if (m.ev === "quit") {
      sys("الغريب أنهى اللعبة.");
      resetGame();
    } else if (m.ev === "move") {
      if (!game || game.g !== "ttt" || game.over) return;
      const opp = game.mark === "X" ? "O" : "X";
      if (game.board[m.i]) return;
      game.board[m.i] = opp;
      game.turn = game.mark;
      checkEnd();
      renderGame();
    }
  }

  function startGame(g, iAmInviter) {
    if (g === "ttt") {
      game = { g, board: Array(9).fill(null), mark: iAmInviter ? "X" : "O", turn: "X", over: false };
    } else {
      game = { g, chosen: null, result: null };
    }
    renderGame();
  }

  function checkEnd() {
    const w = winnerOf(game.board);
    if (w) {
      game.over = true; game.win = w;
      sys(w.mark === game.mark ? "🎉 فزت!" : "😅 الغريب فاز.");
    } else if (game.board.every(Boolean)) {
      game.over = true;
      sys("تعادل 🤝");
    }
  }

  function renderGame() {
    gamePanel.innerHTML = "";
    if (!game) return gamePanel.classList.add("hidden");
    gamePanel.classList.remove("hidden");
    const title = document.createElement("div");
    title.className = "title";
    gamePanel.appendChild(title);

    const row = document.createElement("div");
    row.className = "row";

    // waiting for the other side
    if (game.waiting) {
      title.textContent = "بانتظار موافقة الغريب...";
      const c = btn("إلغاء", () => { send({ t: "game", g: game.g, ev: "quit" }); resetGame(); });
      row.appendChild(c);
      gamePanel.appendChild(row);
      return;
    }
    // invited
    if (game.pending) {
      title.textContent = `الغريب يدعوك للعب ${game.g === "ttt" ? "إكس-أو" : "حجر ورقة مقص"}`;
      row.appendChild(btn("موافق ✅", () => {
        send({ t: "game", g: game.g, ev: "accept" });
        startGame(game.g, false);
      }, "btn primary small"));
      row.appendChild(btn("لا شكراً", () => {
        send({ t: "game", g: game.g, ev: "decline" });
        resetGame();
      }, "btn small"));
      gamePanel.appendChild(row);
      return;
    }

    if (game.g === "ttt") {
      const mine = game.turn === game.mark;
      title.textContent = game.over
        ? "انتهت اللعبة"
        : mine ? `دورك (${game.mark === "X" ? "❌" : "⭕"})` : "دور الغريب...";
      const board = document.createElement("div");
      board.className = "board";
      board.dir = "ltr";
      game.board.forEach((v, i) => {
        const c = document.createElement("button");
        c.className = "cell " + (v === "X" ? "x" : v === "O" ? "o" : "");
        if (game.win && game.win.line.includes(i)) c.classList.add("win");
        c.textContent = v === "X" ? "❌" : v === "O" ? "⭕" : "";
        c.disabled = !!v || game.over || !mine;
        c.addEventListener("click", () => {
          if (game.board[i] || game.over || game.turn !== game.mark) return;
          game.board[i] = game.mark;
          game.turn = game.mark === "X" ? "O" : "X";
          send({ t: "game", g: "ttt", ev: "move", i });
          checkEnd();
          renderGame();
        });
        board.appendChild(c);
      });
      gamePanel.appendChild(board);
    } else {
      title.textContent = game.result
        ? game.result
        : game.chosen ? "بانتظار اختيار الغريب..." : "اختر:";
      const wrap = document.createElement("div");
      wrap.className = "row rps";
      ["r", "p", "s"].forEach((c) => {
        const b = btn(EMO[c], () => {
          if (game.chosen) return;
          game.chosen = c;
          send({ t: "rps", c });
          renderGame();
        });
        b.disabled = !!game.chosen && game.chosen !== c;
        wrap.appendChild(b);
      });
      gamePanel.appendChild(wrap);
    }

    const bottom = document.createElement("div");
    bottom.className = "row";
    if (game.over || game.result) {
      bottom.appendChild(btn("نلعب مرة ثانية 🔁", () => {
        send({ t: "game", g: game.g, ev: "invite" });
        game = { g: game.g, role: "inviter", waiting: true };
        renderGame();
      }, "btn primary small"));
    }
    bottom.appendChild(btn("إغلاق", () => {
      send({ t: "game", g: game.g, ev: "quit" });
      resetGame();
    }, "btn small"));
    gamePanel.appendChild(bottom);
  }

  function onRpsResult(m) {
    if (!game || game.g !== "rps") return;
    const label = { win: "🎉 فزت!", lose: "😅 الغريب فاز", draw: "🤝 تعادل" }[m.res];
    game.result = `أنت ${EMO[m.you]}  ضد  ${EMO[m.opp]} الغريب. ${label}`;
    game.chosen = null;
    renderGame();
  }

  function btn(text, fn, cls) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    if (cls) b.className = cls;
    else b.className = "btn small";
    b.addEventListener("click", fn);
    return b;
  }
})();
