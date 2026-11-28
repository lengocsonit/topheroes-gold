(function () {
  "use strict";

  // ===== Cấu hình =====
  var ZALO_LINK = "https://zalo.me/0372751032";
  var FALLBACK_VCB = 168;   // tỷ giá Vietcombank dự phòng (đ/¥) khi không lấy được dữ liệu
  var MARKUP = 1;           // cộng thêm 1đ mỗi yên
  var ACTIVATION_YEN = 150; // gói kích hoạt chuyển vùng, tính 1 lần mỗi đơn
  var SERVICE_FEE_VND = 0;  // phí dịch vụ hiện tại
  var STALE_DAYS = 4;       // quá số ngày này thì cảnh báo tỷ giá cũ

  var PACKS = [
    { id: "s", name: "Gói nhỏ",  yen: 700,  vn: 119000, max: 2 },
    { id: "m", name: "Gói vừa",  yen: 1450, vn: 229000, max: 1 },
    { id: "l", name: "Gói lớn",  yen: 2900, vn: 449000, max: 1 }
  ];

  var state = { vcb: FALLBACK_VCB, live: false, updated: null, qty: { s: 0, m: 0, l: 0 } };

  // ===== Tiện ích =====
  var nf = new Intl.NumberFormat("vi-VN");
  function vnd(n) { return nf.format(Math.round(n)) + "đ"; }
  function yenFmt(n) { return "¥" + nf.format(n); }
  function rateFmt(n) { return (Math.round(n * 100) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 }); }
  function $(id) { return document.getElementById(id); }
  function appliedRate() { return state.vcb + MARKUP; }

  function fmtDateTime(d) {
    var parts = {};
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric", hourCycle: "h23"
    }).formatToParts(d).forEach(function (x) { parts[x.type] = x.value; });
    return parts.hour + ":" + parts.minute + " ngày " + parts.day + "/" + parts.month + "/" + parts.year + " (giờ Việt Nam)";
  }

  // ===== Gói nạp =====
  function buildPacks() {
    var html = PACKS.map(function (p) {
      return '<article class="pack">' +
        '<span class="pack-badge">+110%</span>' +
        '<svg class="pack-art" viewBox="0 0 120 64" aria-hidden="true"><use href="#bar"/></svg>' +
        '<div class="pack-name">' + p.name + '</div>' +
        '<div class="pack-yen">' + yenFmt(p.yen) + '</div>' +
        '<div class="pack-rows">' +
          '<div class="pack-row"><span>Qua dịch vụ</span><b data-pack-price="' + p.id + '"></b></div>' +
          '<div class="pack-row"><span>Cửa hàng Việt Nam</span><b>' + vnd(p.vn) + '</b></div>' +
        '</div>' +
        '<div class="pack-limit">Tối đa ' + p.max + ' lần mỗi tuần</div>' +
      '</article>';
    }).join("");
    $("packs").innerHTML = html;
  }

  // ===== Máy tính =====
  function buildPicker() {
    $("calc-pick").innerHTML = PACKS.map(function (p) {
      return '<div class="pick" id="pick-' + p.id + '">' +
        '<div class="pick-name"><b>' + p.name + ' ' + yenFmt(p.yen) + '</b><span>Tối đa ' + p.max + ' lần mỗi tuần</span></div>' +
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

  function orderText() {
    var lines = [];
    var yen = 0;
    PACKS.forEach(function (p) {
      var q = state.qty[p.id];
      if (q > 0) { lines.push(q + " × gói " + yenFmt(p.yen)); yen += q * p.yen; }
    });
    if (!lines.length) return "";
    yen += ACTIVATION_YEN;
    var total = yen * appliedRate() + SERVICE_FEE_VND;
    return "Chào bạn, mình muốn nạp hộ Gold Top Heroes: " + lines.join(", ") +
      " (+ gói kích hoạt ¥150). Tổng ước tính " + vnd(total) + ".";
  }

  function renderReceipt() {
    var rows = "";
    var yenTotal = 0;
    var any = false;

    PACKS.forEach(function (p) {
      var q = state.qty[p.id];
      if (q > 0) {
        any = true;
        yenTotal += q * p.yen;
        rows += '<div class="r-row"><span class="r-l">' + q + ' × ' + p.name + ' ' + yenFmt(p.yen) + '</span><span class="r-v">' + yenFmt(q * p.yen) + '</span></div>';
      }
    });

    if (!any) {
      $("receipt-body").innerHTML = '<p class="r-empty">Bấm dấu + để chọn gói bạn muốn nạp</p>';
      $("order-label").textContent = "Chat Zalo ngay";
      return;
    }

    yenTotal += ACTIVATION_YEN;
    var rate = appliedRate();
    var total = yenTotal * rate + SERVICE_FEE_VND;

    rows += '<div class="r-row"><span class="r-l">Gói kích hoạt chuyển vùng<small>Vật phẩm tặng vào tài khoản bạn, tính 1 lần mỗi đơn</small></span><span class="r-v">' + yenFmt(ACTIVATION_YEN) + '</span></div>';
    rows += '<div class="r-row r-sep"><span class="r-l"><b>Tổng tiền yên</b></span><span class="r-v">' + yenFmt(yenTotal) + '</span></div>';
    rows += '<div class="r-row r-muted"><span class="r-l">Tỷ giá Vietcombank' + (state.live ? '' : '<small>Tạm dùng, chưa lấy được tỷ giá</small>') + '</span><span class="r-v">' + rateFmt(state.vcb) + 'đ / ¥</span></div>';
    rows += '<div class="r-row r-muted"><span class="r-l">Cộng thêm</span><span class="r-v">' + MARKUP + 'đ / ¥</span></div>';
    rows += '<div class="r-row"><span class="r-l">Tỷ giá áp dụng</span><span class="r-v">' + rateFmt(rate) + 'đ / ¥</span></div>';
    rows += '<div class="r-row r-muted"><span class="r-l">Phí dịch vụ</span><span class="r-v">' + vnd(SERVICE_FEE_VND) + '</span></div>';
    rows += '<div class="r-total"><span>Bạn trả khoảng</span><b>' + vnd(total) + '</b></div>';

    $("receipt-body").innerHTML = rows;
    $("order-label").textContent = "Chốt đơn qua Zalo";
  }

  function renderCompare() {
    var rate = appliedRate();
    $("compare").innerHTML = PACKS.map(function (p) {
      return '<div class="cmp">' +
        '<div class="cmp-head">' + p.name + ' ' + yenFmt(p.yen) + '</div>' +
        '<div class="cmp-cols">' +
          '<div class="cmp-col cmp-vn"><span>Cửa hàng Việt Nam</span><b>' + vnd(p.vn) + '</b></div>' +
          '<div class="cmp-col cmp-us"><span>Qua dịch vụ</span><b>' + vnd(p.yen * rate) + '</b><small>' + nf.format(p.yen) + ' × ' + rateFmt(rate) + '</small></div>' +
        '</div>' +
      '</div>';
    }).join("");
  }

  function renderPackPrices() {
    var rate = appliedRate();
    PACKS.forEach(function (p) {
      var el = document.querySelector('[data-pack-price="' + p.id + '"]');
      if (el) el.textContent = "≈ " + vnd(p.yen * rate);
    });
  }

  function renderRateBox() {
    var box = $("rate-box");
    if (state.live && state.updated) {
      var ageDays = (Date.now() - state.updated.getTime()) / 86400000;
      var stale = ageDays > STALE_DAYS;
      box.className = "rate-box" + (stale ? " warn" : "");
      box.innerHTML = "Tỷ giá Vietcombank (bán tiền mặt, yên Nhật): <b>" + rateFmt(state.vcb) + "đ / ¥</b>" +
        "<small>Cập nhật lúc " + fmtDateTime(state.updated) + ". Nguồn: Vietcombank." +
        (stale ? " Tỷ giá này đã cũ, số tiền cuối cùng theo biên lai." : "") + "</small>";
    } else {
      box.className = "rate-box warn";
      box.innerHTML = "<b>Chưa lấy được tỷ giá Vietcombank.</b> Tạm dùng " + rateFmt(FALLBACK_VCB) + "đ / ¥." +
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
    renderCompare();
    renderPackPrices();
    renderRateBox();
  }

  // ===== Chốt đơn: sao chép nội dung đơn rồi mở Zalo =====
  function setupOrderButton() {
    $("order-btn").addEventListener("click", function () {
      var text = orderText();
      var hint = $("copy-hint");
      if (!text) { hint.hidden = true; return; }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { hint.hidden = false; }, function () { hint.hidden = true; });
        }
      } catch (err) { hint.hidden = true; }
    });
  }

  // ===== Đếm ngược tới lần làm mới giới hạn: 02:00 UTC thứ Hai =====
  function renderCountdown() {
    var now = new Date();
    var d = now.getUTCDay();
    var add = (1 - d + 7) % 7;
    var next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add, 2, 0, 0);
    if (next <= now.getTime()) next += 7 * 86400000;
    var diff = next - now.getTime();
    var days = Math.floor(diff / 86400000);
    var hours = Math.floor((diff % 86400000) / 3600000);
    $("reset-countdown").textContent = "Còn " + days + " ngày " + hours + " giờ nữa.";
  }

  // ===== Tỷ giá Vietcombank (file rates.json do GitHub Actions cập nhật) =====
  function loadRate() {
    return fetch("rates.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
      .then(function (j) {
        var v = Number(j.jpy_sell);
        var d = j.updated ? new Date(j.updated) : null;
        if (!isFinite(v) || v < 50 || v > 400 || !d || isNaN(d.getTime())) throw new Error("bad");
        state.vcb = v; state.live = true; state.updated = d;
      })
      .catch(function () { state.vcb = FALLBACK_VCB; state.live = false; state.updated = null; });
  }

  // ===== Khởi động =====
  buildPacks();
  buildPicker();
  setupOrderButton();
  renderCountdown();
  render();
  loadRate().then(render);
})();
