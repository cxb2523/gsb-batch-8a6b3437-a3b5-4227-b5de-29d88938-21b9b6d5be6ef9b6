import {FONT_FAMILIES, FONT_WEIGHTS, TEXT_TAGS, type Element, type FontFamily, type FontWeight, type Layout, type TextTag} from './types';
import type {Project} from './projects';

const MAX_BYTES = 25 * 1024 * 1024;
const colorPattern = /^#[0-9a-fA-F]{6}$/;
const idPattern = /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/;
const imagePattern = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function object(value: unknown): Record<string, unknown> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), 'Invalid project structure.');
  return value as Record<string, unknown>;
}
function number(value: unknown, min: number, max: number): number {
  check(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max, 'Invalid element dimensions or styles.');
  return value;
}
function color(value: unknown): string {
  check(typeof value === 'string' && colorPattern.test(value), 'Invalid project color.');
  return value;
}
function layout(value: unknown): Layout {
  const data = object(value), viewport = object(data.viewport);
  check(data.version === 1, 'This layout version is not supported.');
  const width = number(viewport.width, 1, 10000), height = number(viewport.height, 1, 10000);
  check(Number.isInteger(width) && Number.isInteger(height) && width * height <= 4000000, 'Invalid project viewport.');
  check(Array.isArray(data.elements) && data.elements.length <= 500, 'Projects support up to 500 elements.');
  const ids = new Set<string>();
  const elements: Element[] = data.elements.map(raw => {
    const e = object(raw);
    check(typeof e.id === 'string' && idPattern.test(e.id) && !ids.has(e.id), 'Invalid or duplicate element ID.');
    ids.add(e.id);
    check(typeof e.type === 'string' && ['text','button','input','container','image'].includes(e.type), 'Unsupported element type.');
    const item: Element = {id:e.id, type:e.type, x:number(e.x,0,10000), y:number(e.y,0,10000), width:number(e.width,Number.MIN_VALUE,10000), height:number(e.height,Number.MIN_VALUE,10000)};
    for (const key of ['text','parent_id'] as const) {
      if (e[key] == null) continue;
      check(typeof e[key] === 'string' && (key === 'text' ? e[key].length <= 10000 : idPattern.test(e[key])), 'Invalid element text or parent.');
      item[key] = e[key];
    }
    for (const key of ['background','border','color','dark_background','dark_border','dark_color'] as const) if (e[key] != null) item[key] = color(e[key]);
    if (e.radius != null) item.radius = number(e.radius,0,5000);
    if (e.border_width != null) item.border_width = number(e.border_width,0,50);
    if (e.font_size != null) item.font_size = number(e.font_size,1,500);
    if(e.font_family!=null){check((FONT_FAMILIES as readonly string[]).includes(e.font_family as string),'Invalid font family.');item.font_family=e.font_family as FontFamily;}
    if (e.font_weight != null) {check((FONT_WEIGHTS as readonly unknown[]).includes(e.font_weight),'Invalid font weight.');item.font_weight=e.font_weight as FontWeight;}
    if (e.line_height != null) item.line_height=number(e.line_height,.5,3);
    if (e.text_align != null) {check(e.text_align==='left'||e.text_align==='center'||e.text_align==='right','Invalid text alignment.');item.text_align=e.text_align;}
    if (e.wrap != null) {check(typeof e.wrap==='boolean','Invalid text wrapping.');item.wrap=e.wrap;}
    if (e.tag != null) {check((TEXT_TAGS as readonly unknown[]).includes(e.tag),'Invalid text tag.');item.tag=e.tag as TextTag;}
    if (e.placeholder != null) {check(typeof e.placeholder==='string'&&e.placeholder.length<=500,'Invalid placeholder.');item.placeholder=e.placeholder;}
    if (e.confidence != null) item.confidence = number(e.confidence,0,1);
    if (e.geometry != null) {
      check(e.geometry === 'ellipse' || e.geometry === 'rounded-rectangle', 'Invalid element geometry.');
      item.geometry = e.geometry;
    }
    if (item.type === 'image') {
      check(typeof e.src === 'string' && e.src.length <= 1500000 && imagePattern.test(e.src), 'Invalid embedded image.');
      item.src = e.src;
    }
    return item;
  });
  const limitations = data.limitations ?? [];
  check(Array.isArray(limitations) && limitations.length <= 20 && limitations.every(v => typeof v === 'string' && v.length <= 2000), 'Invalid layout notes.');
  check(data.responsive==null||typeof data.responsive==='boolean','Invalid responsive setting.');
  check(data.dark_mode==null||typeof data.dark_mode==='boolean','Invalid dark mode setting.');
  const result: Layout = {version:1, responsive:data.responsive===true, viewport:{width,height}, background:color(data.background), elements, limitations};
  if (data.dark_mode===true) result.dark_mode=true;
  if (data.dark_background!=null) result.dark_background=color(data.dark_background);
  check(new TextEncoder().encode(JSON.stringify(result)).length <= 12 * 1024 * 1024, 'This layout is too large to render.');
  return result;
}
export function parseProjectBackup(text: string): Omit<Project, 'id' | 'updatedAt'> {
  check(new TextEncoder().encode(text).length <= MAX_BYTES, 'Choose a backup under 25 MiB.');
  let parsed: unknown;
  try {parsed = JSON.parse(text);} catch {throw new Error('This file is not a valid ScreenWeave backup.');}
  const data = object(parsed);
  check(data.format === 'screenweave-project' && data.version === 1, 'Choose a ScreenWeave project backup (version 1).');
  const p = object(data.project);
  check(typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= 100, 'Invalid project name.');
  check(typeof p.source === 'string' && p.source.length <= 7 * 1024 * 1024 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(p.source), 'Invalid reference screenshot.');
  const current = layout(p.layout), original = layout(p.original);
  check(current.viewport.width === original.viewport.width && current.viewport.height === original.viewport.height, 'Project viewport sizes do not match.');
  return {name:p.name.trim(), source:p.source, layout:current, original};
}
export function downloadBackup(project: Project) {
  const text = JSON.stringify({format:'screenweave-project', version:1, project:{name:project.name, source:project.source, layout:project.layout, original:project.original}});
  const blob = new Blob([text], {type:'application/json'});
  check(blob.size <= MAX_BYTES, 'This project exceeds the 25 MiB backup limit.');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = (project.name.replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,60) || 'project') + '.screenweave.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
