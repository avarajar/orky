/* Built from packages/console/src/components/AgentRooms.tsx: the drawing Orky has today. */
(() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res) => function __init() {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  };
  var __commonJS = (cb, mod) => function __require() {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  };

  // packages/console/src/config/agentRooms.ts
  function roleHue(type) {
    const known = ROLE_HUES[type] ?? ROLE_HUES[type.split(":").pop() ?? ""];
    if (known) return known;
    let h = 0;
    for (const ch of type) h = h * 31 + ch.charCodeAt(0) >>> 0;
    return OTHER_HUES[h % OTHER_HUES.length];
  }
  function assignRooms(prev, agents) {
    const byId = new Map(agents.map((a) => [a.id, a]));
    const next = {};
    for (const [id, slot] of Object.entries(prev)) if (byId.has(id)) next[id] = slot;
    const fresh = agents.filter((a) => !(a.id in next)).sort((x, y) => x.startedAt - y.startedAt);
    for (const a of fresh) {
      const used = new Set(Object.values(next));
      let slot = ROOM_SLOTS.find((s) => !used.has(s));
      if (!slot) {
        const oldest = Object.entries(next).map(([id, s]) => ({ id, s, a: byId.get(id) })).filter((x) => x.a.state === "done").sort((x, y) => (x.a.endedAt ?? 0) - (y.a.endedAt ?? 0))[0];
        if (!oldest) continue;
        delete next[oldest.id];
        slot = oldest.s;
      }
      next[a.id] = slot;
    }
    return next;
  }
  var ROLE_HUES, OTHER_HUES, roleLabel, ROOM_SLOTS;
  var init_agentRooms = __esm({
    "packages/console/src/config/agentRooms.ts"() {
      "use strict";
      ROLE_HUES = {
        Explore: "--hue-cyan",
        "general-purpose": "--hue-iris",
        "code-review": "--hue-orchid",
        "claude-code-guide": "--hue-lime",
        Plan: "--hue-sky"
      };
      OTHER_HUES = ["--hue-azure", "--hue-sky", "--hue-iris", "--hue-orchid", "--hue-lime", "--hue-cyan"];
      roleLabel = (type) => type.split(":").pop() || type;
      ROOM_SLOTS = ["A", "B", "C", "F", "E", "D"];
    }
  });

  // rooms-entry.ts
  var require_rooms_entry = __commonJS({
    "rooms-entry.ts"() {
      init_agentRooms();
      var C = 60;
      var CO = C * 0.866;
      var SI = C * 0.5;
      var OX = 175;
      var OY = 92;
      var H = 52;
      var PH = 9;
      var TK = 0.07;
      var P = (x, y, z = 0) => [OX + (x - y) * CO, OY + (x + y) * SI - z];
      var pts = (...ps) => ps.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
      var quad = (x0, y0, x1, y1, z = 0) => pts(P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z));
      var wY = (y, x0, x1, z0, z1) => pts(P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1));
      var wX = (x, y0, y1, z0, z1) => pts(P(x, y0, z0), P(x, y1, z0), P(x, y1, z1), P(x, y0, z1));
      var poly = (p, attrs = "") => `<polygon points="${p}" ${attrs}/>`;
      var box = (x0, y0, x1, y1, z, top, l, r, z0 = 0) => poly(quad(x0, y0, x1, y1, z), `fill="${top}"`) + poly(pts(P(x0, y1, z), P(x1, y1, z), P(x1, y1, z0), P(x0, y1, z0)), `fill="${l}"`) + poly(pts(P(x1, y0, z), P(x1, y1, z), P(x1, y1, z0), P(x1, y0, z0)), `fill="${r}"`);
      var SLOTS = [
        { id: "D", x: 0, y: 0, wall: "y", corner: true },
        { id: "A", x: 1, y: 0, wall: "y" },
        { id: "B", x: 2, y: 0, wall: "y" },
        { id: "E", x: 3, y: 0, wall: "y" },
        { id: "C", x: 0, y: 1, wall: "x" },
        { id: "F", x: 0, y: 2, wall: "x" }
      ];
      function hat(role) {
        switch (role) {
          case "Explore":
            return '<line x1="0" y1="-43" x2="1.5" y2="-50" stroke="#14173A" stroke-width="1.5" stroke-linecap="round"/><circle cx="1.8" cy="-51.5" r="2.8" fill="#EEF0FF"/>';
          case "general-purpose":
            return '<path d="M-12.6 -34 Q-13 -46.5 0 -46.5 Q13 -46.5 12.6 -34 Q0 -37 -12.6 -34Z" style="fill:color-mix(in srgb,var(--rc) 55%,#14173A)"/><path d="M-12.6 -34 Q0 -37 12.6 -34" stroke="#EEF0FF" stroke-width="2" fill="none" opacity=".8"/><circle cx="0" cy="-47.5" r="3.3" fill="#EEF0FF"/>';
          case "code-review":
            return '<g fill="rgba(238,240,255,.22)" stroke="#14173A" stroke-width="1.3"><circle cx="-4.6" cy="-31" r="3.8"/><circle cx="4.6" cy="-31" r="3.8"/></g><path d="M-0.8 -31.4 h1.6" stroke="#14173A" stroke-width="1.3"/>';
          case "claude-code-guide":
            return '<path d="M-13 -42 L0 -47.5 L13 -42 L0 -36.5Z" fill="#14173A"/><path d="M-7 -40 v3.6 q7 3.4 14 0 v-3.6" fill="#14173A"/><path d="M0 -42 L10 -40 L10.5 -34" stroke="var(--ar-wait)" stroke-width="1.1" fill="none"/><circle cx="10.5" cy="-33.5" r="1.4" fill="var(--ar-wait)"/>';
          case "Plan":
            return '<path d="M-13.5 -35 Q-13 -47.5 0 -47.5 Q13 -47.5 13.5 -35Z" fill="#F2EEE2"/><path d="M-16 -35 h32" stroke="#F2EEE2" stroke-width="2.6" stroke-linecap="round"/><path d="M0 -47.5 v12" stroke="#CFC8B2" stroke-width="2"/>';
          case "main":
            return '<path d="M-14.5 -31 C-14.5 -51 14.5 -51 14.5 -31" stroke="#EEF0FF" stroke-width="2.4" fill="none"/><rect x="-17.5" y="-36" width="6" height="10" rx="3" fill="#14173A"/><rect x="11.5" y="-36" width="6" height="10" rx="3" fill="#14173A"/><path d="M14.5 -27 q-1 6 -8 6.5" stroke="#14173A" stroke-width="1.2" fill="none"/><circle cx="6" cy="-20.5" r="1.4" fill="#14173A"/>';
        }
        return "";
      }
      function toy(role, u) {
        const clay = (shape) => `${shape.replace("/>", ' fill="var(--rc)"/>')}${shape.replace("/>", ` fill="url(#${u}clayLo)"/>`)}${shape.replace("/>", ` fill="url(#${u}clayHi)"/>`)}`;
        return `<g class="toy">
    <ellipse cx="0" cy="0" rx="14" ry="3.6" fill="rgba(3,4,16,.45)"/>
    <g class="bodyg">
      ${clay('<rect x="-11.5" y="-25" width="23" height="25" rx="10.5"/>')}
      <ellipse class="arm arm-l" cx="-11" cy="-15" rx="4.2" ry="5.4" fill="var(--rc)" style="filter:brightness(.82)"/>
      <ellipse class="arm arm-r" cx="11" cy="-15" rx="4.2" ry="5.4" fill="var(--rc)" style="filter:brightness(.82)"/>
      <g class="headg">
        ${clay('<circle cx="0" cy="-31" r="13.2"/>')}
        <g class="open"><g class="blink"><ellipse cx="-4.6" cy="-31" rx="1.8" ry="2.4" fill="#14173A"/><ellipse cx="4.6" cy="-31" rx="1.8" ry="2.4" fill="#14173A"/><circle cx="-4" cy="-31.9" r=".7" fill="#fff"/><circle cx="5.2" cy="-31.9" r=".7" fill="#fff"/></g>
          <path d="M-2.2 -26.3 Q0 -24.6 2.2 -26.3" stroke="#14173A" stroke-width="1.2" fill="none" stroke-linecap="round"/></g>
        <g class="shut" stroke="#14173A" stroke-width="1.3" fill="none" stroke-linecap="round"><path d="M-6.4 -30.6 q1.8 1.6 3.6 0"/><path d="M2.8 -30.6 q1.8 1.6 3.6 0"/><path d="M-1.6 -26 h3.2"/></g>
        <ellipse cx="-8.2" cy="-27" rx="2.5" ry="1.5" fill="#FF8FA3" opacity=".55"/><ellipse cx="8.2" cy="-27" rx="2.5" ry="1.5" fill="#FF8FA3" opacity=".55"/>
        ${hat(role)}
      </g>
    </g>
  </g>`;
      }
      function bubble(x, y, s) {
        const b = (cls, color, txt) => `<g class="bubble ${cls}"><g class="bob"><path d="M0 0 h20 a7.5 7.5 0 0 1 0 15 h-12 l-6 4.5 l1.2 -4.6 a7.5 7.5 0 0 1 -3.2 -14.9z" transform="translate(-2 0)" fill="${color}"/><text x="10" y="11.6" text-anchor="middle" font-family="Bricolage Grotesque, sans-serif" font-weight="700" font-size="12" fill="#0B0D22">${txt}</text></g></g>`;
        return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s})">${b("b-perm", "var(--ar-perm)", "!")}${b("b-wait", "var(--ar-wait)", "?")}${b("b-err", "var(--ar-err)", "\xD7")}</g>`;
      }
      function workstation(ax, ay, d, scale, role, u) {
        const [cx, cy] = P(ax, ay);
        const dz = 13 * scale;
        const desk = box(ax + 0.08, ay + 0.08, ax + 0.08 + d, ay + 0.08 + d, dz, "#5B63B9", "#3B4292", "#2F357C");
        const [lx, ly] = P(ax + 0.08 + d * 0.38, ay + 0.08 + d * 0.38, dz);
        const lw = 14 * scale, lh = 9.5 * scale;
        return `
    <g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${scale})">${toy(role, u)}</g>
    ${desk}
    <circle class="lidglow" cx="${lx.toFixed(1)}" cy="${(ly - lh * 0.6).toFixed(1)}" r="${(13 * scale).toFixed(1)}" fill="var(--lc)" opacity=".38" filter="url(#${u}soft)"/>
    <g transform="translate(${lx.toFixed(1)} ${ly.toFixed(1)})">
      <rect class="lid" x="${(-lw / 2).toFixed(1)}" y="${(-lh).toFixed(1)}" width="${lw.toFixed(1)}" height="${lh.toFixed(1)}" rx="1.8" fill="#C7CCF4"/>
      <rect x="${(-lw / 2).toFixed(1)}" y="${(-lh).toFixed(1)}" width="${lw.toFixed(1)}" height="1.6" rx=".8" fill="var(--lc)" opacity=".9" class="lidglow"/>
      <circle cx="0" cy="${(-lh / 2).toFixed(1)}" r="1.6" fill="#8E95D2"/>
      <rect x="${(-lw / 2 - 2).toFixed(1)}" y="-1" width="${(lw + 4).toFixed(1)}" height="2.2" rx="1.1" fill="#A3A9E2"/>
    </g>
    ${bubble(cx - 11.5 * scale, cy - 71 * scale, scale)}`;
      }
      function roomParts(s, role, u) {
        const { x, y } = s;
        const id = `${u}${s.id}`;
        const [mx, my] = P(x + 0.5, y + 0.5);
        const floorPts = quad(x, y, x + 1, y + 1);
        const isY = s.wall === "y";
        const wall = isY ? wY(0, x, x + 1, 0, H) : wX(0, y, y + 1, 0, H);
        const cap = isY ? pts(P(x, 0, H), P(x + 1, 0, H), P(x + 1, -TK, H), P(x, -TK, H)) : pts(P(0, y, H), P(0, y + 1, H), P(-TK, y + 1, H), P(-TK, y, H));
        const ends = isY ? pts(P(x + 1, -TK, 0), P(x + 1, 0, 0), P(x + 1, 0, H), P(x + 1, -TK, H)) : pts(P(-TK, y + 1, 0), P(0, y + 1, 0), P(0, y + 1, H), P(-TK, y + 1, H));
        const door = isY ? { face: wY(0, x + 0.39, x + 0.61, 0, 25), knob: P(x + 0.57, 0, 12), badge: P(x + 0.5, 0, 14), lamp: P(x + 0.5, 0, 35) } : { face: wX(0, y + 0.39, y + 0.61, 0, 25), knob: P(0, y + 0.57, 12), badge: P(0, y + 0.5, 14), lamp: P(0, y + 0.5, 35) };
        const xwall = s.corner ? {
          face: wX(0, 0, 1, 0, H),
          cap: pts(P(0, 0, H), P(0, 1, H), P(-TK, 1, H), P(-TK, -TK, H), P(0, -TK, H)),
          end: pts(P(-TK, 1, 0), P(0, 1, 0), P(0, 1, H), P(-TK, 1, H))
        } : null;
        if (!role) {
          return {
            floor: `<polygon points="${floorPts}" fill="rgba(178,188,255,.025)" stroke="rgba(178,188,255,.22)" stroke-width="1" stroke-dasharray="3 3"/><circle cx="${mx}" cy="${my}" r="2" fill="rgba(178,188,255,.25)"/>`,
            wall: `<polygon points="${wall}" fill="none" stroke="rgba(178,188,255,.14)" stroke-dasharray="3 4"/>${xwall ? `<polygon points="${xwall.face}" fill="none" stroke="rgba(178,188,255,.14)" stroke-dasharray="3 4"/>` : ""}`,
            props: ""
          };
        }
        const win = s.corner ? `<polygon points="${wX(0, 0.22, 0.62, 21, 41)}" fill="#070920" stroke="#3A4090" stroke-width="2.5"/>
      <circle cx="${P(0, 0.34, 34)[0]}" cy="${P(0, 0.34, 34)[1]}" r=".9" fill="#fff"/><circle cx="${P(0, 0.5, 27)[0]}" cy="${P(0, 0.5, 27)[1]}" r=".7" fill="#CDD3FF"/>
      <circle cx="${P(0, 0.47, 36)[0]}" cy="${P(0, 0.47, 36)[1]}" r="3.4" fill="#F5F1D8" opacity=".85"/>
      <polygon points="${wX(0, 0.42, 0.42, 21, 41)}" stroke="#3A4090" stroke-width="2"/>` : "";
        const planks = [1, 2, 3].map((k) => `<line x1="${P(x + k / 4, y)[0]}" y1="${P(x + k / 4, y)[1]}" x2="${P(x + k / 4, y + 1)[0]}" y2="${P(x + k / 4, y + 1)[1]}"/>`).join("");
        const floor = `
    <defs><clipPath id="cl-${id}"><polygon points="${floorPts}"/></clipPath>
      <radialGradient id="lp-${id}"><stop offset="0" style="stop-color:var(--lc);stop-opacity:.85"/><stop offset=".55" style="stop-color:var(--lc);stop-opacity:.3"/><stop offset="1" style="stop-color:var(--lc);stop-opacity:0"/></radialGradient></defs>
    <g class="floorin">
      <polygon points="${floorPts}" fill="#2D3277"/>
      <g stroke="rgba(214,220,255,.05)" stroke-width="1" clip-path="url(#cl-${id})">${planks}</g>
      <g clip-path="url(#cl-${id})"><ellipse class="pool" cx="${mx}" cy="${my + 2}" rx="54" ry="31" fill="url(#lp-${id})"/></g>
      <polygon class="dark" points="${floorPts}" fill="#03041A"/>
      <polygon class="edge" points="${quad(x + 0.03, y + 0.03, x + 0.97, y + 0.97)}"/>
    </g>
    <g class="puff" style="transform-box:fill-box;transform-origin:center">
      <ellipse cx="${mx - 20}" cy="${my + 6}" rx="10" ry="5" fill="rgba(214,220,255,.35)"/><ellipse cx="${mx + 18}" cy="${my + 8}" rx="9" ry="4.5" fill="rgba(214,220,255,.3)"/><ellipse cx="${mx}" cy="${my + 14}" rx="11" ry="5" fill="rgba(214,220,255,.3)"/>
    </g>`;
        const [lpx, lpy] = door.lamp, [bgx, bgy] = door.badge;
        const wallG = `
    <defs><radialGradient id="ww-${id}" gradientUnits="userSpaceOnUse" cx="${lpx}" cy="${lpy}" r="46"><stop offset="0" style="stop-color:var(--lc);stop-opacity:.5"/><stop offset="1" style="stop-color:var(--lc);stop-opacity:0"/></radialGradient></defs>
    <g class="wallseg">
      ${xwall ? `<polygon points="${xwall.face}" fill="#232860"/><polygon points="${wX(0, 0, 1, 0, 6)}" fill="rgba(0,0,0,.22)"/>${win}<polygon points="${xwall.cap}" fill="#4A51A3"/><polygon points="${xwall.end}" fill="#191D4C"/><polygon class="dark" points="${xwall.face}" fill="#03041A"/>` : ""}
      <polygon points="${wall}" fill="${isY ? "#2B3173" : "#232860"}"/>
      <polygon points="${isY ? wY(0, x, x + 1, 0, 6) : wX(0, y, y + 1, 0, 6)}" fill="rgba(0,0,0,.22)"/>
      <polygon class="wash" points="${wall}" fill="url(#ww-${id})"/>
      <polygon points="${door.face}" style="fill:color-mix(in srgb,var(--rc) 62%,#14173A)" stroke="#14173A" stroke-width="1.4"/>
      <circle cx="${door.knob[0]}" cy="${door.knob[1]}" r="1.3" fill="#EEF0FF"/>
      <polygon points="${cap}" fill="#4A51A3"/>
      <polygon points="${ends}" fill="#191D4C"/>
      <polygon class="dark" points="${wall}" fill="#03041A"/>
      <circle class="glow" cx="${lpx}" cy="${lpy}" r="9" fill="var(--lc)" opacity=".75" filter="url(#${u}soft)"/>
      <ellipse class="bulb" cx="${lpx}" cy="${lpy}" rx="4.2" ry="2.6" style="fill:color-mix(in srgb,var(--lc) 45%,#fff)"/>
      <g transform="translate(${bgx} ${bgy})"><g class="check"><circle r="6.4" fill="#EEF0FF" stroke="#0B0D22" stroke-width="1.2"/><path d="M-2.6 0.2 l1.9 1.9 l3.4 -3.6" stroke="#0B0D22" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g></g>
    </g>`;
        return { floor, wall: wallG, props: `<g class="propsin">${workstation(x + 0.34, y + 0.34, 0.4, 1, role, u)}</g>` };
      }
      function staticScene(u) {
        const m = 0.12;
        const defs = `
    <radialGradient id="${u}clayHi" cx=".32" cy=".26" r=".62"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <radialGradient id="${u}clayLo" cx=".45" cy=".3" r=".85"><stop offset=".55" stop-color="#0B0D22" stop-opacity="0"/><stop offset="1" stop-color="#0B0D22" stop-opacity=".5"/></radialGradient>
    <filter id="${u}soft" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="4"/></filter>`;
        const plate = `<ellipse cx="${P(2, 1.5)[0]}" cy="${P(2, 1.5)[1] + 46}" rx="196" ry="44" fill="rgba(3,4,16,.5)" filter="url(#${u}soft)"/>` + poly(quad(-m, -m, 4 + m, 3 + m), 'fill="#181C48"') + poly(pts(P(-m, 3 + m, 0), P(4 + m, 3 + m, 0), P(4 + m, 3 + m, -12), P(-m, 3 + m, -12)), 'fill="#11143A"') + poly(pts(P(4 + m, -m, 0), P(4 + m, 3 + m, 0), P(4 + m, 3 + m, -12), P(4 + m, -m, -12)), 'fill="#0D1031"') + `<polyline points="${pts(P(-m, 3 + m, 0), P(4 + m, 3 + m, 0), P(4 + m, -m, 0))}" fill="none" stroke="rgba(214,220,255,.12)"/>`;
        const partY = (k, x0, x1) => poly(pts(P(x0, k, 0), P(x1, k, 0), P(x1, k, PH), P(x0, k, PH)), 'fill="#363C88"') + poly(pts(P(x0, k, PH), P(x1, k, PH), P(x1, k - TK, PH), P(x0, k - TK, PH)), 'fill="#5058AC"');
        const partX = (k, y0, y1) => poly(wX(k, y0, y1, 0, PH), 'fill="#2C3277"') + poly(pts(P(k, y0, PH), P(k, y1, PH), P(k - TK, y1, PH), P(k - TK, y0, PH)), 'fill="#5058AC"');
        const parts = partX(1, 0, 1) + partX(2, 0, 1) + partX(3, 0, 1) + partY(1, 0, 1) + partY(2, 0, 1) + partY(1, 1, 1.3) + partY(1, 1.7, 2.3) + partY(1, 2.7, 3.3) + partY(1, 3.7, 4) + partX(1, 1, 1.3) + partX(1, 1.7, 2.3) + partX(1, 2.7, 3);
        const mPlanks = Array.from({ length: 11 }, (_, k) => {
          const xx = 1 + (k + 1) / 4;
          return `<line x1="${P(xx, 1)[0]}" y1="${P(xx, 1)[1]}" x2="${P(xx, 3)[0]}" y2="${P(xx, 3)[1]}"/>`;
        }).join("");
        const [mcx, mcy] = P(2.7, 2.1);
        const mainFloor = `
    <defs><clipPath id="${u}cl-main"><polygon points="${quad(1, 1, 4, 3)}"/></clipPath>
      <radialGradient id="${u}lp-main"><stop offset="0" style="stop-color:var(--lc);stop-opacity:.5"/><stop offset=".6" style="stop-color:var(--lc);stop-opacity:.14"/><stop offset="1" style="stop-color:var(--lc);stop-opacity:0"/></radialGradient></defs>
    <polygon points="${quad(1, 1, 4, 3)}" fill="#30357C"/>
    <g stroke="rgba(214,220,255,.05)" clip-path="url(#${u}cl-main)">${mPlanks}</g>
    <polygon points="${quad(1.75, 1.45, 3.55, 2.75)}" style="fill:color-mix(in srgb,var(--ar-claude) 20%,#30357C)" stroke="color-mix(in srgb,var(--ar-claude) 45%,transparent)" stroke-width="1.5" stroke-dasharray="1 3.5" stroke-linecap="round"/>
    <g clip-path="url(#${u}cl-main)"><ellipse class="pool" cx="${mcx}" cy="${mcy}" rx="120" ry="66" fill="url(#${u}lp-main)"/></g>
    <polygon class="edge" points="${quad(1.03, 1.03, 3.97, 2.97)}"/>`;
        const pot = box(3.55, 1.18, 3.8, 1.43, 11, "#C77CCF", "#9E5AA8", "#874A91");
        const [px, py] = P(3.675, 1.305, 11);
        const plant = `${pot}<g transform="translate(${px} ${py})"><ellipse cx="-6" cy="-9" rx="6" ry="9" fill="#2FA77A" transform="rotate(-25 -6 -9)"/><ellipse cx="6" cy="-10" rx="6" ry="10" fill="#3CC28C" transform="rotate(22 6 -10)"/><ellipse cx="0" cy="-15" rx="6" ry="11" fill="#6FE6B0"/></g>`;
        const [fx, fy] = P(1.35, 2.62);
        const lamp = `<ellipse cx="${fx}" cy="${fy}" rx="7" ry="3" fill="#14173A"/><rect x="${fx - 1}" y="${fy - 40}" width="2" height="40" fill="#8E95D2"/>
    <circle class="glow" cx="${fx}" cy="${fy - 42}" r="12" fill="var(--lc)" opacity=".55" filter="url(#${u}soft)"/>
    <path d="M${fx - 8} ${fy - 38} L${fx - 4.5} ${fy - 48} L${fx + 4.5} ${fy - 48} L${fx + 8} ${fy - 38}Z" fill="#E8E3FF"/>`;
        const mug = P(3.06, 2.1, 17);
        const mainProps = `${lamp}${workstation(2.42, 1.92, 0.62, 1.4, "main", u)}
    <g transform="translate(${mug[0]} ${mug[1]})"><rect x="-3" y="-7" width="6" height="7" rx="1.5" fill="#EEF0FF"/><path d="M3 -5.5 q3 .5 0 3.5" stroke="#EEF0FF" stroke-width="1.2" fill="none"/></g>
    ${plant}`;
        return { defs, plate, parts, mainFloor, mainProps };
      }
      var lum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      var KEEP = /* @__PURE__ */ new Set(["#14173a", "#0b0d22", "#c7ccf4", "#a3a9e2", "#8e95d2", "#eef0ff", "#e8e3ff"]);
      var tokens = {};
      var recolour = (s) => s.replace(/#[0-9A-Fa-f]{6}\b/g, (x) => {
        const k = x.toLowerCase();
        if (KEEP.has(k)) return x;
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(k.slice(i, i + 2), 16));
        if (!(b > r && b > g && b - Math.min(r, g) > 14) || lum(r, g, b) > 0.6) return x;
        tokens[k.slice(1)] = lum(r, g, b);
        return "var(--b-" + k.slice(1) + ")";
      });
      var n = 0;
      window.AgentRooms = {
        tokens,
        hue: roleHue,
        label: roleLabel,
        svg(agents, main) {
          const u = "r" + ++n + "-", sc = staticScene(u), rooms = assignRooms({}, agents), by = {};
          for (const a of agents) if (rooms[a.id]) by[rooms[a.id]] = a;
          const parts = Object.fromEntries(SLOTS.map((s) => [s.id, roomParts(s, by[s.id] ? roleLabel(by[s.id].type) : null, u)]));
          const g = (layer, s) => {
            const a = by[s.id];
            return '<g class="ar-slot' + (a ? " ar-hot" : "") + '" data-state="' + (a ? a.room : "empty") + '"' + (a ? ' data-room="' + a.id + '" style="--rc:var(' + roleHue(a.type) + ')"' : "") + ">" + parts[s.id][layer] + "</g>";
          };
          const m = (html, cls) => '<g class="ar-slot" data-state="' + main + '" data-room="main" style="--rc:var(--ar-claude)">' + html + "</g>";
          return recolour('<svg viewBox="0 0 400 322" aria-hidden="true"><defs>' + sc.defs + "</defs><g>" + sc.plate + "</g>" + SLOTS.map((s) => g("wall", s)).join("") + SLOTS.map((s) => g("floor", s)).join("") + m(sc.mainFloor) + "<g>" + sc.parts + "</g>" + SLOTS.map((s) => g("props", s)).join("") + m(sc.mainProps) + "</svg>");
        }
      };
    }
  });
  require_rooms_entry();
})();
