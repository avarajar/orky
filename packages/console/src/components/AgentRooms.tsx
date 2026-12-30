import { type FunctionComponent, type JSX } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { SubagentEntry, SubagentsView } from '@forge-dev/core'
import { useNow } from '../hooks/useNow.js'
import { plural, toolWords } from '../config/words.js'
import type { SessionView } from '../state/live.js'
import { Side } from './Side.js'
import {
  assignRooms, formatSpan, mainRoomState, roleHue, roleLabel, subagentRoomState,
  type RoomSlot, type RoomState,
} from '../config/agentRooms.js'

// A small isometric building: the main agent in the big room, a room per subagent. Everything drawn is also in the list under it.

/* ---------- isometric geometry (SVG strings; a room's markup changes only when its subagent does) ---------- */
const C = 60, CO = C * 0.866, SI = C * 0.5, OX = 175, OY = 92, H = 52, PH = 9, TK = 0.07
type Pt = [number, number]
const P = (x: number, y: number, z = 0): Pt => [OX + (x - y) * CO, OY + (x + y) * SI - z]
const pts = (...ps: Pt[]) => ps.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
const quad = (x0: number, y0: number, x1: number, y1: number, z = 0) => pts(P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z))
const wY = (y: number, x0: number, x1: number, z0: number, z1: number) => pts(P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1))
const wX = (x: number, y0: number, y1: number, z0: number, z1: number) => pts(P(x, y0, z0), P(x, y1, z0), P(x, y1, z1), P(x, y0, z1))
const poly = (p: string, attrs = '') => `<polygon points="${p}" ${attrs}/>`
const box = (x0: number, y0: number, x1: number, y1: number, z: number, top: string, l: string, r: string, z0 = 0) =>
  poly(quad(x0, y0, x1, y1, z), `fill="${top}"`)
  + poly(pts(P(x0, y1, z), P(x1, y1, z), P(x1, y1, z0), P(x0, y1, z0)), `fill="${l}"`)
  + poly(pts(P(x1, y0, z), P(x1, y1, z), P(x1, y1, z0), P(x1, y0, z0)), `fill="${r}"`)

interface SlotGeo { id: RoomSlot; x: number; y: number; wall: 'x' | 'y'; corner?: boolean }
// six rooms in an L along the tall back walls, drawn back to front
const SLOTS: SlotGeo[] = [
  { id: 'D', x: 0, y: 0, wall: 'y', corner: true },
  { id: 'A', x: 1, y: 0, wall: 'y' },
  { id: 'B', x: 2, y: 0, wall: 'y' },
  { id: 'E', x: 3, y: 0, wall: 'y' },
  { id: 'C', x: 0, y: 1, wall: 'x' },
  { id: 'F', x: 0, y: 2, wall: 'x' },
]

function hat(role: string): string {
  switch (role) {
    case 'Explore': return '<line x1="0" y1="-43" x2="1.5" y2="-50" stroke="#14173A" stroke-width="1.5" stroke-linecap="round"/><circle cx="1.8" cy="-51.5" r="2.8" fill="#EEF0FF"/>'
    case 'general-purpose': return '<path d="M-12.6 -34 Q-13 -46.5 0 -46.5 Q13 -46.5 12.6 -34 Q0 -37 -12.6 -34Z" style="fill:color-mix(in srgb,var(--rc) 55%,#14173A)"/><path d="M-12.6 -34 Q0 -37 12.6 -34" stroke="#EEF0FF" stroke-width="2" fill="none" opacity=".8"/><circle cx="0" cy="-47.5" r="3.3" fill="#EEF0FF"/>'
    case 'code-review': return '<g fill="rgba(238,240,255,.22)" stroke="#14173A" stroke-width="1.3"><circle cx="-4.6" cy="-31" r="3.8"/><circle cx="4.6" cy="-31" r="3.8"/></g><path d="M-0.8 -31.4 h1.6" stroke="#14173A" stroke-width="1.3"/>'
    case 'claude-code-guide': return '<path d="M-13 -42 L0 -47.5 L13 -42 L0 -36.5Z" fill="#14173A"/><path d="M-7 -40 v3.6 q7 3.4 14 0 v-3.6" fill="#14173A"/><path d="M0 -42 L10 -40 L10.5 -34" stroke="var(--ar-wait)" stroke-width="1.1" fill="none"/><circle cx="10.5" cy="-33.5" r="1.4" fill="var(--ar-wait)"/>'
    case 'Plan': return '<path d="M-13.5 -35 Q-13 -47.5 0 -47.5 Q13 -47.5 13.5 -35Z" fill="#F2EEE2"/><path d="M-16 -35 h32" stroke="#F2EEE2" stroke-width="2.6" stroke-linecap="round"/><path d="M0 -47.5 v12" stroke="#CFC8B2" stroke-width="2"/>'
    case 'main': return '<path d="M-14.5 -31 C-14.5 -51 14.5 -51 14.5 -31" stroke="#EEF0FF" stroke-width="2.4" fill="none"/><rect x="-17.5" y="-36" width="6" height="10" rx="3" fill="#14173A"/><rect x="11.5" y="-36" width="6" height="10" rx="3" fill="#14173A"/><path d="M14.5 -27 q-1 6 -8 6.5" stroke="#14173A" stroke-width="1.2" fill="none"/><circle cx="6" cy="-20.5" r="1.4" fill="#14173A"/>'
  }
  return ''
}

function toy(role: string, u: string): string {
  const clay = (shape: string) => `${shape.replace('/>', ' fill="var(--rc)"/>')}${shape.replace('/>', ` fill="url(#${u}clayLo)"/>`)}${shape.replace('/>', ` fill="url(#${u}clayHi)"/>`)}`
  return `<g class="toy">
    <ellipse cx="0" cy="0" rx="14" ry="3.6" fill="rgba(0,0,0,.45)"/>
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
  </g>`
}

function bubble(x: number, y: number, s: number): string {
  const b = (cls: string, color: string, txt: string) => `<g class="bubble ${cls}"><g class="bob"><path d="M0 0 h20 a7.5 7.5 0 0 1 0 15 h-12 l-6 4.5 l1.2 -4.6 a7.5 7.5 0 0 1 -3.2 -14.9z" transform="translate(-2 0)" fill="${color}"/><text x="10" y="11.6" text-anchor="middle" font-family="-apple-system, system-ui, sans-serif" font-weight="700" font-size="12" fill="#0B0D22">${txt}</text></g></g>`
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s})">${b('b-perm', 'var(--ar-perm)', '!')}${b('b-wait', 'var(--ar-wait)', '?')}${b('b-err', 'var(--ar-err)', '×')}</g>`
}

function workstation(ax: number, ay: number, d: number, scale: number, role: string, u: string): string {
  const [cx, cy] = P(ax, ay)
  const dz = 13 * scale
  const desk = box(ax + 0.08, ay + 0.08, ax + 0.08 + d, ay + 0.08 + d, dz, 'var(--b-5b63b9)', 'var(--b-3b4292)', 'var(--b-2f357c)')
  const [lx, ly] = P(ax + 0.08 + d * 0.38, ay + 0.08 + d * 0.38, dz)
  const lw = 14 * scale, lh = 9.5 * scale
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
    ${bubble(cx - 11.5 * scale, cy - 71 * scale, scale)}`
}

interface RoomParts { floor: string; wall: string; props: string }

function roomParts(s: SlotGeo, role: string | null, u: string): RoomParts {
  const { x, y } = s
  const id = `${u}${s.id}`
  const [mx, my] = P(x + 0.5, y + 0.5)
  const floorPts = quad(x, y, x + 1, y + 1)
  const isY = s.wall === 'y'
  const wall = isY ? wY(0, x, x + 1, 0, H) : wX(0, y, y + 1, 0, H)
  const cap = isY ? pts(P(x, 0, H), P(x + 1, 0, H), P(x + 1, -TK, H), P(x, -TK, H)) : pts(P(0, y, H), P(0, y + 1, H), P(-TK, y + 1, H), P(-TK, y, H))
  const ends = isY ? pts(P(x + 1, -TK, 0), P(x + 1, 0, 0), P(x + 1, 0, H), P(x + 1, -TK, H)) : pts(P(-TK, y + 1, 0), P(0, y + 1, 0), P(0, y + 1, H), P(-TK, y + 1, H))
  const door = isY
    ? { face: wY(0, x + 0.39, x + 0.61, 0, 25), knob: P(x + 0.57, 0, 12), badge: P(x + 0.5, 0, 14), lamp: P(x + 0.5, 0, 35) }
    : { face: wX(0, y + 0.39, y + 0.61, 0, 25), knob: P(0, y + 0.57, 12), badge: P(0, y + 0.5, 14), lamp: P(0, y + 0.5, 35) }
  const xwall = s.corner ? {
    face: wX(0, 0, 1, 0, H), cap: pts(P(0, 0, H), P(0, 1, H), P(-TK, 1, H), P(-TK, -TK, H), P(0, -TK, H)),
    end: pts(P(-TK, 1, 0), P(0, 1, 0), P(0, 1, H), P(-TK, 1, H)),
  } : null
  if (!role) {
    // an empty lot: a dashed plot and the outline of a wall not built yet
    return {
      floor: `<polygon points="${floorPts}" fill="rgba(178,188,255,.025)" stroke="rgba(178,188,255,.22)" stroke-width="1" stroke-dasharray="3 3"/><circle cx="${mx}" cy="${my}" r="2" fill="rgba(178,188,255,.25)"/>`,
      wall: `<polygon points="${wall}" fill="none" stroke="rgba(178,188,255,.14)" stroke-dasharray="3 4"/>${xwall ? `<polygon points="${xwall.face}" fill="none" stroke="rgba(178,188,255,.14)" stroke-dasharray="3 4"/>` : ''}`,
      props: '',
    }
  }
  const win = s.corner ? `<polygon points="${wX(0, 0.22, 0.62, 21, 41)}" fill="var(--b-070920)" stroke="var(--b-3a4090)" stroke-width="2.5"/>
      <circle cx="${P(0, 0.34, 34)[0]}" cy="${P(0, 0.34, 34)[1]}" r=".9" fill="#fff"/><circle cx="${P(0, 0.5, 27)[0]}" cy="${P(0, 0.5, 27)[1]}" r=".7" fill="#CDD3FF"/>
      <circle cx="${P(0, 0.47, 36)[0]}" cy="${P(0, 0.47, 36)[1]}" r="3.4" fill="#F5F1D8" opacity=".85"/>
      <polygon points="${wX(0, 0.42, 0.42, 21, 41)}" stroke="var(--b-3a4090)" stroke-width="2"/>` : ''
  const planks = [1, 2, 3].map(k => `<line x1="${P(x + k / 4, y)[0]}" y1="${P(x + k / 4, y)[1]}" x2="${P(x + k / 4, y + 1)[0]}" y2="${P(x + k / 4, y + 1)[1]}"/>`).join('')
  const floor = `
    <defs><clipPath id="cl-${id}"><polygon points="${floorPts}"/></clipPath>
      <radialGradient id="lp-${id}"><stop offset="0" style="stop-color:var(--lc);stop-opacity:.85"/><stop offset=".55" style="stop-color:var(--lc);stop-opacity:.3"/><stop offset="1" style="stop-color:var(--lc);stop-opacity:0"/></radialGradient></defs>
    <g class="floorin">
      <polygon points="${floorPts}" fill="var(--b-2d3277)"/>
      <g stroke="rgba(214,220,255,.05)" stroke-width="1" clip-path="url(#cl-${id})">${planks}</g>
      <g clip-path="url(#cl-${id})"><ellipse class="pool" cx="${mx}" cy="${my + 2}" rx="54" ry="31" fill="url(#lp-${id})"/></g>
      <polygon class="dark" points="${floorPts}" fill="var(--b-03041a)"/>
      <polygon class="edge" points="${quad(x + 0.03, y + 0.03, x + 0.97, y + 0.97)}"/>
    </g>
    <g class="puff" style="transform-box:fill-box;transform-origin:center">
      <ellipse cx="${mx - 20}" cy="${my + 6}" rx="10" ry="5" fill="rgba(214,220,255,.35)"/><ellipse cx="${mx + 18}" cy="${my + 8}" rx="9" ry="4.5" fill="rgba(214,220,255,.3)"/><ellipse cx="${mx}" cy="${my + 14}" rx="11" ry="5" fill="rgba(214,220,255,.3)"/>
    </g>`
  const [lpx, lpy] = door.lamp, [bgx, bgy] = door.badge
  const wallG = `
    <defs><radialGradient id="ww-${id}" gradientUnits="userSpaceOnUse" cx="${lpx}" cy="${lpy}" r="46"><stop offset="0" style="stop-color:var(--lc);stop-opacity:.5"/><stop offset="1" style="stop-color:var(--lc);stop-opacity:0"/></radialGradient></defs>
    <g class="wallseg">
      ${xwall ? `<polygon points="${xwall.face}" fill="var(--b-232860)"/><polygon points="${wX(0, 0, 1, 0, 6)}" fill="rgba(0,0,0,.22)"/>${win}<polygon points="${xwall.cap}" fill="var(--b-4a51a3)"/><polygon points="${xwall.end}" fill="var(--b-191d4c)"/><polygon class="dark" points="${xwall.face}" fill="var(--b-03041a)"/>` : ''}
      <polygon points="${wall}" fill="${isY ? 'var(--b-2b3173)' : 'var(--b-232860)'}"/>
      <polygon points="${isY ? wY(0, x, x + 1, 0, 6) : wX(0, y, y + 1, 0, 6)}" fill="rgba(0,0,0,.22)"/>
      <polygon class="wash" points="${wall}" fill="url(#ww-${id})"/>
      <polygon points="${door.face}" style="fill:color-mix(in srgb,var(--rc) 62%,#14173A)" stroke="#14173A" stroke-width="1.4"/>
      <circle cx="${door.knob[0]}" cy="${door.knob[1]}" r="1.3" fill="#EEF0FF"/>
      <polygon points="${cap}" fill="var(--b-4a51a3)"/>
      <polygon points="${ends}" fill="var(--b-191d4c)"/>
      <polygon class="dark" points="${wall}" fill="var(--b-03041a)"/>
      <circle class="glow" cx="${lpx}" cy="${lpy}" r="9" fill="var(--lc)" opacity=".75" filter="url(#${u}soft)"/>
      <ellipse class="bulb" cx="${lpx}" cy="${lpy}" rx="4.2" ry="2.6" style="fill:color-mix(in srgb,var(--lc) 45%,#fff)"/>
      <g transform="translate(${bgx} ${bgy})"><g class="check"><circle r="6.4" fill="#EEF0FF" stroke="#0B0D22" stroke-width="1.2"/><path d="M-2.6 0.2 l1.9 1.9 l3.4 -3.6" stroke="#0B0D22" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g></g>
    </g>`
  return { floor, wall: wallG, props: `<g class="propsin">${workstation(x + 0.34, y + 0.34, 0.4, 1, role, u)}</g>` }
}

function staticScene(u: string) {
  const m = 0.12
  const defs = `
    <radialGradient id="${u}clayHi" cx=".32" cy=".26" r=".62"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <radialGradient id="${u}clayLo" cx=".45" cy=".3" r=".85"><stop offset=".55" stop-color="#0B0D22" stop-opacity="0"/><stop offset="1" stop-color="#0B0D22" stop-opacity=".5"/></radialGradient>
    <filter id="${u}soft" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="4"/></filter>`
  const plate = `<ellipse cx="${P(2, 1.5)[0]}" cy="${P(2, 1.5)[1] + 46}" rx="196" ry="44" fill="rgba(0,0,0,.5)" filter="url(#${u}soft)"/>`
    + poly(quad(-m, -m, 4 + m, 3 + m), 'fill="var(--b-181c48)"')
    + poly(pts(P(-m, 3 + m, 0), P(4 + m, 3 + m, 0), P(4 + m, 3 + m, -12), P(-m, 3 + m, -12)), 'fill="var(--b-11143a)"')
    + poly(pts(P(4 + m, -m, 0), P(4 + m, 3 + m, 0), P(4 + m, 3 + m, -12), P(4 + m, -m, -12)), 'fill="var(--b-0d1031)"')
    + `<polyline points="${pts(P(-m, 3 + m, 0), P(4 + m, 3 + m, 0), P(4 + m, -m, 0))}" fill="none" stroke="rgba(214,220,255,.12)"/>`
  // low partitions with doorways into the main room
  const partY = (k: number, x0: number, x1: number) => poly(pts(P(x0, k, 0), P(x1, k, 0), P(x1, k, PH), P(x0, k, PH)), 'fill="var(--b-363c88)"') + poly(pts(P(x0, k, PH), P(x1, k, PH), P(x1, k - TK, PH), P(x0, k - TK, PH)), 'fill="var(--b-5058ac)"')
  const partX = (k: number, y0: number, y1: number) => poly(wX(k, y0, y1, 0, PH), 'fill="var(--b-2c3277)"') + poly(pts(P(k, y0, PH), P(k, y1, PH), P(k - TK, y1, PH), P(k - TK, y0, PH)), 'fill="var(--b-5058ac)"')
  const parts = partX(1, 0, 1) + partX(2, 0, 1) + partX(3, 0, 1) + partY(1, 0, 1) + partY(2, 0, 1)
    + partY(1, 1, 1.3) + partY(1, 1.7, 2.3) + partY(1, 2.7, 3.3) + partY(1, 3.7, 4)
    + partX(1, 1, 1.3) + partX(1, 1.7, 2.3) + partX(1, 2.7, 3)
  const mPlanks = Array.from({ length: 11 }, (_, k) => { const xx = 1 + (k + 1) / 4; return `<line x1="${P(xx, 1)[0]}" y1="${P(xx, 1)[1]}" x2="${P(xx, 3)[0]}" y2="${P(xx, 3)[1]}"/>` }).join('')
  const [mcx, mcy] = P(2.7, 2.1)
  const mainFloor = `
    <defs><clipPath id="${u}cl-main"><polygon points="${quad(1, 1, 4, 3)}"/></clipPath>
      <radialGradient id="${u}lp-main"><stop offset="0" style="stop-color:var(--lc);stop-opacity:.5"/><stop offset=".6" style="stop-color:var(--lc);stop-opacity:.14"/><stop offset="1" style="stop-color:var(--lc);stop-opacity:0"/></radialGradient></defs>
    <polygon points="${quad(1, 1, 4, 3)}" fill="var(--b-30357c)"/>
    <g stroke="rgba(214,220,255,.05)" clip-path="url(#${u}cl-main)">${mPlanks}</g>
    <polygon points="${quad(1.75, 1.45, 3.55, 2.75)}" style="fill:color-mix(in srgb,var(--ar-claude) 20%,var(--b-30357c))" stroke="color-mix(in srgb,var(--ar-claude) 45%,transparent)" stroke-width="1.5" stroke-dasharray="1 3.5" stroke-linecap="round"/>
    <g clip-path="url(#${u}cl-main)"><ellipse class="pool" cx="${mcx}" cy="${mcy}" rx="120" ry="66" fill="url(#${u}lp-main)"/></g>
    <polygon class="edge" points="${quad(1.03, 1.03, 3.97, 2.97)}"/>`
  const pot = box(3.55, 1.18, 3.8, 1.43, 11, 'var(--b-c77ccf)', 'var(--b-9e5aa8)', 'var(--b-874a91)')
  const [px, py] = P(3.675, 1.305, 11)
  const plant = `${pot}<g transform="translate(${px} ${py})"><ellipse cx="-6" cy="-9" rx="6" ry="9" fill="#2FA77A" transform="rotate(-25 -6 -9)"/><ellipse cx="6" cy="-10" rx="6" ry="10" fill="#3CC28C" transform="rotate(22 6 -10)"/><ellipse cx="0" cy="-15" rx="6" ry="11" fill="#6FE6B0"/></g>`
  const [fx, fy] = P(1.35, 2.62)
  const lamp = `<ellipse cx="${fx}" cy="${fy}" rx="7" ry="3" fill="#14173A"/><rect x="${fx - 1}" y="${fy - 40}" width="2" height="40" fill="#8E95D2"/>
    <circle class="glow" cx="${fx}" cy="${fy - 42}" r="12" fill="var(--lc)" opacity=".55" filter="url(#${u}soft)"/>
    <path d="M${fx - 8} ${fy - 38} L${fx - 4.5} ${fy - 48} L${fx + 4.5} ${fy - 48} L${fx + 8} ${fy - 38}Z" fill="#E8E3FF"/>`
  const mug = P(3.06, 2.1, 17)
  const mainProps = `${lamp}${workstation(2.42, 1.92, 0.62, 1.4, 'main', u)}
    <g transform="translate(${mug[0]} ${mug[1]})"><rect x="-3" y="-7" width="6" height="7" rx="1.5" fill="#EEF0FF"/><path d="M3 -5.5 q3 .5 0 3.5" stroke="#EEF0FF" stroke-width="1.2" fill="none"/></g>
    ${plant}`
  return { defs, plate, parts, mainFloor, mainProps }
}

let instances = 0

/* ---------- the panel ---------- */

const DOING: Record<RoomState, string> = { work: 'Working', perm: 'Asks permission', wait: 'Waiting for you', err: 'Stopped on an error', done: 'Finished' }
const FEW = 7

interface AgentRoomsProps {
  s: SessionView
  view: SubagentsView | null
  onOpen: (agent: SubagentEntry) => void
}

export const AgentRooms: FunctionComponent<AgentRoomsProps> = ({ s, view, onOpen }) => {
  const now = useNow()
  const u = useMemo(() => `ar${++instances}-`, [])
  const scene = useMemo(() => staticScene(u), [u])
  const agents = view?.agents ?? []
  const roomsRef = useRef<Record<string, RoomSlot>>({})
  const rooms = useMemo(() => (roomsRef.current = assignRooms(roomsRef.current, agents)), [agents])
  const bySlot = useMemo(() => {
    const out: Partial<Record<RoomSlot, SubagentEntry>> = {}
    for (const a of agents) if (rooms[a.id]) out[rooms[a.id]] = a
    return out
  }, [agents, rooms])

  // a room that gets a new subagent after the first draw builds itself up
  const seen = useRef<Partial<Record<RoomSlot, string>> | null>(null)
  const [rising, setRising] = useState<Partial<Record<RoomSlot, boolean>>>({})
  useEffect(() => {
    const prev = seen.current
    const next: Partial<Record<RoomSlot, string>> = {}
    const fresh: RoomSlot[] = []
    for (const slot of SLOTS) {
      const id = bySlot[slot.id]?.id
      if (id) next[slot.id] = id
      if (prev && id && prev[slot.id] !== id) fresh.push(slot.id)
    }
    seen.current = next
    if (!fresh.length) return
    setRising(r => ({ ...r, ...Object.fromEntries(fresh.map(x => [x, true])) }))
    const t = setTimeout(() => setRising(r => { const c = { ...r }; for (const x of fresh) delete c[x]; return c }), 1700)
    return () => clearTimeout(t)
  }, [bySlot])

  const parts = useMemo(() => Object.fromEntries(SLOTS.map((slot) => {
    const a = bySlot[slot.id]
    return [slot.id, { key: a?.id ?? '', ...roomParts(slot, a ? roleLabel(a.type) : null, u) }]
  })) as Record<RoomSlot, RoomParts & { key: string }>, [bySlot, u])

  const [hover, setHover] = useState<{ k: string; left: number; top: number } | null>(null)
  // a row being pointed at lights its room without the card
  const [rowLit, setRowLit] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const lit = hover?.k ?? rowLit
  const building = useRef<HTMLDivElement>(null)
  const mainRoom = mainRoomState(s.state === 'permission' || s.state === 'working' || s.state === 'error' ? s.state : s.live ? 'waiting' : undefined)
  const live = agents.filter(a => a.state !== 'done').sort((x, y) => Number(y.state === 'permission') - Number(x.state === 'permission') || x.startedAt - y.startedAt)
  const off = agents.filter(a => a.state === 'done').sort((x, y) => (y.endedAt ?? 0) - (x.endedAt ?? 0))
  const asking = live.filter(a => a.state === 'permission').length
  const list = [...live, ...off]
  const shown = all ? list : list.slice(0, Math.max(FEW, live.length))

  const roomAt = (target: EventTarget | null) => (target instanceof Element ? target.closest<SVGElement>('[data-k]') : null)
  const onOver = (e: MouseEvent) => {
    const g = roomAt(e.target)
    const host = building.current
    if (!g || !host || hover?.k === g.dataset.k) return
    const r = g.getBoundingClientRect(), b = host.getBoundingClientRect()
    const top = r.top - b.top - 96
    setHover({ k: g.dataset.k!, left: Math.max(8, Math.min(r.left - b.left + r.width / 2 - 113, b.width - 234)), top: top < 6 ? r.bottom - b.top + 6 : top })
  }
  const onOut = (e: MouseEvent) => { if (!roomAt(e.relatedTarget)) setHover(null) }
  const onClick = (e: MouseEvent) => {
    const a = agents.find(x => x.id === roomAt(e.target)?.dataset.k)
    if (a) onOpen(a)
  }

  const slotG = (layer: 'wall' | 'floor' | 'props', slot: SlotGeo) => {
    const a = bySlot[slot.id]
    const p = parts[slot.id]
    return (
      <g
        key={`${layer}-${slot.id}-${p.key}`}
        class={`ar-slot${a ? ' ar-hot' : ''}${rising[slot.id] ? ' rise' : ''}${a && lit === a.id ? ' ar-hl' : ''}`}
        data-state={a ? subagentRoomState(a) : 'empty'}
        data-k={a?.id}
        style={a ? ({ '--rc': `var(${roleHue(a.type)})` } as JSX.CSSProperties) : undefined}
        dangerouslySetInnerHTML={{ __html: p[layer] }}
      />
    )
  }
  const span = (a: SubagentEntry) => formatSpan((a.endedAt ?? now) - a.startedAt)
  const nowOf = (a: SubagentEntry) => a.state === 'done' ? `Finished in ${span(a)}`
    : a.state === 'permission' ? `Asks to use ${[a.tool?.name, a.tool?.target].filter(Boolean).join(' ')}`
    : toolWords(a.tool) || 'Starting'
  const hovered = hover && agents.find(a => a.id === hover.k)
  const claude = { '--rc': 'var(--ar-claude)' } as JSX.CSSProperties

  return (
    <Side title="Agents" aside={live.length ? `${live.length} helping now${asking ? `, ${asking} asking` : ''}` : off.length ? `${off.length} finished` : 'Working alone'}>
      <div ref={building} class="ar-bld" onMouseOver={onOver} onMouseOut={onOut} onMouseLeave={() => setHover(null)} onClick={onClick}>
        <svg viewBox="0 0 400 322" aria-hidden="true">
          <defs dangerouslySetInnerHTML={{ __html: scene.defs }} />
          <g dangerouslySetInnerHTML={{ __html: scene.plate }} />
          <g>{SLOTS.map(slot => slotG('wall', slot))}</g>
          <g>
            {SLOTS.map(slot => slotG('floor', slot))}
            <g class={`ar-slot${lit === 'main' ? ' ar-hl' : ''}`} data-state={mainRoom} data-k="main" style={claude} dangerouslySetInnerHTML={{ __html: scene.mainFloor }} />
          </g>
          <g dangerouslySetInnerHTML={{ __html: scene.parts }} />
          <g>
            {SLOTS.map(slot => slotG('props', slot))}
            <g class="ar-slot" data-state={mainRoom} data-k="main" style={claude} dangerouslySetInnerHTML={{ __html: scene.mainProps }} />
          </g>
        </svg>
        {hover && (hovered || hover.k === 'main') && (
          <div class="o-roomcard" aria-hidden="true" style={{ left: `${hover.left}px`, top: `${hover.top}px` }}>
            {hovered
              ? <><b>{hovered.description ?? roleLabel(hovered.type)}</b><small>{roleLabel(hovered.type)}, {hovered.state === 'done' ? `took ${span(hovered)}` : span(hovered)}, {plural(hovered.toolUses, 'step')}</small><small>{nowOf(hovered)}</small></>
              : <><b>Main agent</b><small>{DOING[mainRoom]}</small><small>{view?.main ? toolWords(view.main.tool) : s.title}</small></>}
          </div>
        )}
      </div>
      {shown.map(a => (
        <button key={a.id} type="button" class={`o-ag ${a.state === 'done' ? 'o-off' : ''} ${lit === a.id ? 'o-lit' : ''}`} onClick={() => onOpen(a)} onMouseEnter={() => setRowLit(a.id)} onMouseLeave={() => setRowLit(null)} onFocus={() => setRowLit(a.id)} onBlur={() => setRowLit(null)}>
          <i style={{ '--c': `var(${roleHue(a.type)})` }} />
          <span class="o-ag-t">{a.description ?? 'No description'}<small class={a.state === 'permission' ? 'o-needs' : ''}>{nowOf(a)}</small></span>
          <span class="o-age">{roleLabel(a.type)}</span>
        </button>
      ))}
      {(list.length > shown.length || all) && <button type="button" class="o-txt" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </Side>
  )
}
