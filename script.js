(function () {
  "use strict";

  // ===== Cấu hình =====
  var FALLBACK_RATE = 168;      // tỷ giá dự phòng (đ/¥) khi không lấy được dữ liệu Vietcombank
  var ACTIVATION_YEN = 150;     // gói 25k (150 yên) để chuyển vùng, tính 1 lần mỗi đơn
  var SERVICE_FEE_VND = 20000;  // phí dịch vụ mỗi đơn
  var STALE_DAYS = 4;           // quá số ngày này thì cảnh báo tỷ giá cũ

  // Tên gói theo giá ở cửa hàng Việt Nam
  var PACKS = [
    { id: "119", name: "Gói 119k", yen: 700,  bonus: 770,  vn: 119000, max: 2, bars: 1 },
    { id: "229", name: "Gói 229k", yen: 1450, bonus: 1595, vn: 229000, max: 1, bars: 3 },
    { id: "449", name: "Gói 449k", yen: 2900, bonus: 3190, vn: 449000, max: 1, bars: 5 }
  ];

  var state = { rate: FALLBACK_RATE, live: false, updated: null, qty: { "119": 0, "229": 0, "449": 0 } };

  // ===== Tiện ích =====
  var nf = new Intl.NumberFormat("vi-VN");
  function vnd(n) { return nf.format(Math.round(n)) + "đ"; }
  function yenFmt(n) { return "¥" + nf.format(n); }
  function rateFmt(n) { return (Math.round(n * 100) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 }); }
  function $(id) { return document.getElementById(id); }

  function fmtDateTime(d) {
    var parts = {};
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric", hourCycle: "h23"
    }).formatToParts(d).forEach(function (x) { parts[x.type] = x.value; });
    return parts.hour + ":" + parts.minute + " ngày " + parts.day + "/" + parts.month + "/" + parts.year + " (giờ Việt Nam)";
  }

  // Hình thỏi vàng cho thẻ gói (1, 3 hoặc 5 thỏi)
  function barsSvg(n) {
    var u = function (x, y, w) { return '<use href="#bar" x="' + x + '" y="' + y + '" width="' + w + '" height="' + Math.round(w * 0.53) + '"/>'; };
    var body = "";
    if (n === 1) body = u(50, 36, 100);
    else if (n === 3) body = u(24, 62, 82) + u(94, 62, 82) + u(59, 28, 82);
    else body = u(8, 68, 76) + u(62, 68, 76) + u(116, 68, 76) + u(35, 36, 76) + u(89, 36, 76);
    return '<svg viewBox="0 0 200 130" aria-hidden="true">' +
      '<ellipse cx="100" cy="112" rx="78" ry="9" fill="#000" opacity=".12"/>' + body +
      '<use href="#spark" x="30" y="14" width="16" height="16"/><use href="#spark" x="160" y="30" width="11" height="11"/>' +
      '</svg>';
  }

  // ===== Thẻ gói nạp (theo kiểu cửa hàng) =====
  function buildPacks() {
    $("packs").innerHTML = PACKS.map(function (p) {
      return '<article class="pack">' +
        '<div class="pack-art"><span class="ribbon">+110%</span>' + barsSvg(p.bars) + '</div>' +
        '<div class="pack-body">' +
          '<div class="pack-tag">' + p.name + '</div>' +
          '<div class="pack-gold">' + nf.format(p.yen) + ' + ' + nf.format(p.bonus) + '</div>' +
          '<div class="pack-unit">Gold Block</div>' +
          '<div class="pack-btn">' + yenFmt(p.yen) + '</div>' +
          '<div class="pack-rows">' +
            '<div class="pack-row"><span>Giá cửa hàng Việt Nam</span><b>' + vnd(p.vn) + '</b></div>' +
            '<div class="pack-row"><span>Tối đa mỗi tuần</span><b>' + p.max + ' lần</b></div>' +
          '</div>' +
        '</div>' +
      '</article>';
    }).join("");
  }

  // ===== Chọn số lượng =====
  function buildPicker() {
    $("calc-pick").innerHTML = PACKS.map(function (p) {
      return '<div class="pick" id="pick-' + p.id + '">' +
        '<div class="pick-name"><b>' + p.name + '</b><span>' + yenFmt(p.yen) + ' · tối đa ' + p.max + ' lần mỗi tuần</span></div>' +
        '<div class="stepper">' +
          '<button type="button" data-act="minus" data-id="' + p.id + '" aria-label="Giảm ' + p.name + '">−</button>' +
          '<output id="qty-' + p.id + '" aria-live="polite">0</output>' +
          '<button type="button" data-act="plus" data-id="' + p.id + '" aria-label="Tăng ' + p.name + '">+</button>' +
        '</div>' +
      '</div>';
    }).join("");

    $("calc-pick").addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-act]");
      if (!btn) return;
      var id = btn.getAttribute("data-id");
      var pack = PACKS.filter(function (p) { return p.id === id; })[0];
      var d = btn.getAttribute("data-act") === "plus" ? 1 : -1;
      state.qty[id] = Math.min(pack.max, Math.max(0, state.qty[id] + d));
      render();
    });
  }

  function totals() {
    var yen = 0, any = false;
    PACKS.forEach(function (p) { var q = state.qty[p.id]; if (q > 0) { any = true; yen += q * p.yen; } });
    if (!any) return null;
    // 3 khoản tách riêng: tiền nạp, gói 25k chuyển vùng, phí dịch vụ (mỗi khoản làm tròn để cộng khớp)
    var nap = Math.round(yen * state.rate);
    var g25 = Math.round(ACTIVATION_YEN * state.rate);
    return { yen: yen, nap: nap, g25: g25, fee: SERVICE_FEE_VND, total: nap + g25 + SERVICE_FEE_VND };
  }

  function orderText() {
    var t = totals();
    if (!t) return "";
    var lines = [];
    PACKS.forEach(function (p) { var q = state.qty[p.id]; if (q > 0) lines.push("- " + q + " × " + p.name + " (" + yenFmt(q * p.yen) + ")"); });
    return "Chào bạn, mình muốn nạp hộ Gold Top Heroes:\n" + lines.join("\n") +
      "\n\nTạm tính:\n" +
      "- Tiền nạp: " + vnd(t.nap) + "\n" +
      "- Gói chuyển vùng 25k: " + vnd(t.g25) + "\n" +
      "- Phí dịch vụ: " + vnd(t.fee) + "\n" +
      "Tổng: " + vnd(t.total) + " (tỷ giá Vietcombank " + rateFmt(state.rate) + "đ/¥)";
  }

  // Sao chép chữ: thử cách đồng bộ trước (chạy được trên iPhone/Safari), rồi tới Clipboard API
  function copyText(text) {
    var ok = false;
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
      document.body.appendChild(ta);
      ta.focus(); ta.select(); ta.setSelectionRange(0, text.length);
      ok = document.execCommand("copy");
      document.body.removeChild(ta);
    } catch (e) { ok = false; }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).catch(function () {}); ok = true; }
    } catch (e2) { /* bỏ qua */ }
    return ok;
  }

  function renderReceipt() {
    var t = totals();
    if (!t) {
      $("receipt-body").innerHTML = '<p class="r-empty">Bấm dấu + để chọn gói cần nạp</p>';
      $("order-label").textContent = "Chat Zalo";
      $("copy-hint").hidden = true;
      return;
    }
    var rows = "";
    PACKS.forEach(function (p) {
      var q = state.qty[p.id];
      if (q > 0) rows += '<div class="r-row"><span class="r-l">' + q + ' × ' + p.name + '<small>' + yenFmt(p.yen) + ' mỗi gói</small></span><span class="r-v">' + yenFmt(q * p.yen) + '</span></div>';
    });
    rows += '<div class="r-row r-sep"><span class="r-l">Tổng tiền gói</span><span class="r-v">' + yenFmt(t.yen) + '</span></div>';
    rows += '<div class="r-row r-muted"><span class="r-l">Tỷ giá Vietcombank' + (state.live ? '' : '<small>Tạm dùng, chưa lấy được tỷ giá</small>') + '</span><span class="r-v">× ' + rateFmt(state.rate) + 'đ / ¥</span></div>';
    rows += '<div class="r-row r-sub"><span class="r-l"><b>1. Tiền nạp</b></span><span class="r-v">' + vnd(t.nap) + '</span></div>';
    rows += '<div class="r-row r-sub"><span class="r-l"><b>2. Gói 25k chuyển vùng</b><small>' + yenFmt(ACTIVATION_YEN) + ' × ' + rateFmt(state.rate) + ', 1 lần mỗi đơn</small></span><span class="r-v">' + vnd(t.g25) + '</span></div>';
    rows += '<div class="r-row r-sub"><span class="r-l"><b>3. Phí dịch vụ</b><small>Cố định mỗi đơn</small></span><span class="r-v">' + vnd(t.fee) + '</span></div>';
    rows += '<div class="r-total"><span>Tổng cộng</span><b>' + vnd(t.total) + '</b></div>';

    $("receipt-body").innerHTML = rows;
    $("order-label").textContent = "Gửi đơn qua Zalo";
  }

  function renderCompare() {
    $("compare").innerHTML = PACKS.map(function (p) {
      return '<div class="cmp">' +
        '<div class="cmp-head">' + p.name + ' <small>(' + yenFmt(p.yen) + ')</small></div>' +
        '<div class="cmp-cols">' +
          '<div class="cmp-col cmp-vn"><span>Cửa hàng Việt Nam</span><b>' + vnd(p.vn) + '</b></div>' +
          '<div class="cmp-col cmp-us"><span>Quy đổi từ yên</span><b>' + vnd(p.yen * state.rate) + '</b><small>' + nf.format(p.yen) + ' × ' + rateFmt(state.rate) + '</small></div>' +
        '</div>' +
      '</div>';
    }).join("");
  }

  function renderRateBox() {
    var box = $("rate-box");
    if (state.live && state.updated) {
      var stale = (Date.now() - state.updated.getTime()) / 86400000 > STALE_DAYS;
      box.className = "rate-box" + (stale ? " warn" : "");
      box.innerHTML = "Tỷ giá Vietcombank (yên Nhật, bán): <b>" + rateFmt(state.rate) + "đ / ¥</b>" +
        "<small>Cập nhật lúc " + fmtDateTime(state.updated) + ". Nguồn: Vietcombank." +
        (stale ? " Tỷ giá này đã cũ, số tiền cuối cùng theo biên lai." : "") + "</small>";
    } else {
      box.className = "rate-box warn";
      box.innerHTML = "<b>Chưa lấy được tỷ giá Vietcombank.</b> Tạm dùng " + rateFmt(FALLBACK_RATE) + "đ / ¥." +
        "<small>Đây không phải tỷ giá trực tiếp. Số tiền cuối cùng theo tỷ giá lúc mua, ghi trên biên lai.</small>";
    }
  }

  function render() {
    PACKS.forEach(function (p) {
      var q = state.qty[p.id];
      $("qty-" + p.id).textContent = q;
      $("pick-" + p.id).classList.toggle("active", q > 0);
      document.querySelector('[data-act="minus"][data-id="' + p.id + '"]').disabled = q <= 0;
      document.querySelector('[data-act="plus"][data-id="' + p.id + '"]').disabled = q >= p.max;
    });
    renderReceipt();
    renderOrderPreview();
    renderCompare();
    renderRateBox();
  }

  // ===== Gửi đơn: sao chép nội dung đơn rồi mở Zalo =====
  function setupOrderButton() {
    // Bấm nút: sao chép nội dung đơn rồi để liên kết mở Zalo như bình thường
    $("order-btn").addEventListener("click", function () {
      var text = orderText();
      var hint = $("copy-hint");
      if (!text) { hint.hidden = true; return; }
      var ok = copyText(text);
      hint.textContent = ok
        ? "Đã sao chép nội dung đơn. Vào Zalo, nhấn giữ ô chat rồi chọn Dán."
        : "Chưa tự sao chép được. Bấm 'Sao chép nội dung' bên dưới rồi dán vào Zalo.";
      hint.className = "copy-hint" + (ok ? "" : " bad");
      hint.hidden = false;
    });

    $("copy-order").addEventListener("click", function () {
      var btn = $("copy-order");
      var ok = copyText(orderText());
      btn.textContent = ok ? "Đã sao chép" : "Hãy chọn và sao chép thủ công";
      setTimeout(function () { btn.textContent = "Sao chép nội dung"; }, 2000);
    });
  }

  function renderOrderPreview() {
    var text = orderText();
    $("order-preview").hidden = !text;
    $("order-text").value = text;
  }

  // ===== Sao chép số tài khoản =====
  function setupCopyBank() {
    var btn = $("copy-bank");
    btn.addEventListener("click", function () {
      var no = $("bank-no").textContent.replace(/\s+/g, "");
      var ok = copyText(no);
      btn.textContent = ok ? "Đã sao chép" : "Hãy chọn số và sao chép thủ công";
      setTimeout(function () { btn.textContent = "Sao chép số tài khoản"; }, 2000);
    });
  }

  // ===== Đếm ngược tới lần làm mới giới hạn: 02:00 UTC thứ Hai =====
  function renderCountdown() {
    var now = new Date();
    var add = (1 - now.getUTCDay() + 7) % 7;
    var next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add, 2, 0, 0);
    if (next <= now.getTime()) next += 7 * 86400000;
    var diff = next - now.getTime();
    var days = Math.floor(diff / 86400000), hours = Math.floor((diff % 86400000) / 3600000);
    $("reset-countdown").textContent = "Còn " + (days > 0 ? days + " ngày " : "") + hours + " giờ nữa.";
  }

  // ===== Tỷ giá Vietcombank (rates.json do GitHub Actions cập nhật) =====
  function loadRate() {
    return fetch("rates.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
      .then(function (j) {
        var v = Number(j.jpy_sell);
        var d = j.updated ? new Date(j.updated) : null;
        if (!isFinite(v) || v < 50 || v > 400 || !d || isNaN(d.getTime())) throw new Error("bad");
        state.rate = v; state.live = true; state.updated = d;
      })
      .catch(function () { state.rate = FALLBACK_RATE; state.live = false; state.updated = null; });
  }

  // ===== Khởi động =====
  buildPacks();
  buildPicker();
  setupOrderButton();
  setupCopyBank();
  renderCountdown();
  setInterval(renderCountdown, 60000);
  render();
  loadRate().then(render);
})();
