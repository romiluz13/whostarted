import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { count, memory } from './format.js';

const INK = '#2A0F33';
const PINK = '#F5B5C4';
const PAPER = '#FFFBFC';
const STRING = '#E0183F';

export function card({ agents, started, startedKb, leftovers, leftoversKb }) {
  const headline = leftovers ? count(leftovers, 'process', 'processes') : 'Nothing';
  const detail = leftovers ? `left behind, holding ${memory(leftoversKb)}` : 'left behind. Tidy.';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="Helvetica Neue, Helvetica, Arial, sans-serif">
  <rect width="1200" height="630" fill="${PINK}"/>
  <path fill="${INK}" fill-rule="evenodd" d="M70 330 220 130h910v400H220zM232 292a38 38 0 1 0 0 76 38 38 0 0 0 0-76z"/>
  <path fill="none" stroke="${STRING}" stroke-width="14" stroke-linecap="round" d="M232 330C232 170 120 150 -20 60"/>
  <text x="330" y="225" fill="${PINK}" font-size="38">What did my coding agents leave running?</text>
  <text x="326" y="335" fill="${PAPER}" font-size="100" font-weight="700">${headline}</text>
  <text x="330" y="402" fill="${PAPER}" font-size="48">${detail}</text>
  <text x="330" y="480" fill="${PINK}" font-size="30">${count(agents, 'agent')} running, ${count(started, 'process', 'processes')} started, ${memory(startedKb)}</text>
  <text x="70" y="595" fill="${INK}" font-size="34" font-weight="700">whostarted</text>
  <text x="1130" y="595" fill="${INK}" font-size="30" text-anchor="end">npx whostarted</text>
</svg>
`;
}

export function sentence({ agents, started, startedKb, leftovers, leftoversKb }) {
  const left = leftovers
    ? `${count(leftovers, 'process', 'processes')} left behind, holding ${memory(leftoversKb)}`
    : 'nothing left behind';
  return `My coding agents: ${agents} running, ${count(started, 'process', 'processes')} started (${memory(startedKb)}), ${left}. Counted by whostarted.`;
}

export async function share(sums) {
  writeFileSync('whostarted-card.svg', card(sums));
  let saved = 'whostarted-card.svg';
  try {
    await promisify(execFile)('/usr/bin/sips', ['-s', 'format', 'png', 'whostarted-card.svg', '--out', 'whostarted-card.png'], { timeout: 20000 });
    saved = 'whostarted-card.png and whostarted-card.svg';
  } catch {
    console.error('macOS could not make the PNG, so only the SVG was saved.');
  }
  console.log(`${sentence(sums)}\n\nSaved ${saved} here. They hold totals only.`);
  return 0;
}
