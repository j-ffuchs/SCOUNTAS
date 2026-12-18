const OPERADORES_2 = ['>=', '<=', '<>'];
const OPERADORES_1_CHAR = ['>', '<', '=', '-'];

export function detectarOperador(termo) {
  const t = termo.trim();
  for (const op of OPERADORES_2) {
    if (t.startsWith(op)) return { operador: op, valor: t.slice(op.length).trim() };
  }
  for (const op of OPERADORES_1_CHAR) {
    if (t.startsWith(op)) {
      return { operador: op === '-' ? '<>' : op, valor: t.slice(op.length).trim() };
    }
  }
  return { operador: '=', valor: t };
}

function isMesAno(valor) {
  const m = /^(\d{1,2})\/(\d{4})$/.exec(valor);
  if (!m) return false;
  const mes = Number(m[1]);
  const ano = Number(m[2]);
  return mes >= 1 && mes <= 12 && ano >= 1900 && ano <= 2100;
}

function isAno(valor) {
  if (!/^\d{4}$/.test(valor)) return false;
  const ano = Number(valor);
  return ano >= 1900 && ano <= 2100;
}

function isDataCompleta(valor) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const d = new Date(`${valor}T00:00:00`);
    return !Number.isNaN(d.getTime());
  }
  const br = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(valor);
  if (!br) return false;
  const dia = Number(br[1]);
  const mes = Number(br[2]);
  const ano = Number(br[3]);
  if (mes < 1 || mes > 12 || ano < 1900 || ano > 2100) return false;
  const d = new Date(ano, mes - 1, dia);
  return d.getFullYear() === ano && d.getMonth() === mes - 1 && d.getDate() === dia;
}

function isInteiro(valor) {
  return /^-?\d+$/.test(valor);
}

function isFloat(valor) {
  return /^-?\d+[.,]\d+$/.test(valor);
}

export function detectarTipoValor(valor) {
  const v = valor.trim();
  if (v === '') return 'S';
  if (isMesAno(v)) return 'M';
  if (isAno(v)) return 'A';
  if (isDataCompleta(v)) return 'D';
  if (isInteiro(v)) return 'I';
  if (isFloat(v)) return 'F';
  return 'S';
}

export function dividirTermos(texto) {
  const termos = [];
  let atual = '';
  let emAspas = false;
  for (let i = 0; i < texto.length; i += 1) {
    const ch = texto[i];
    if (ch === '"') {
      emAspas = !emAspas;
      continue;
    }
    if (ch === ' ' && !emAspas) {
      const t = atual.trim();
      if (t !== '') termos.push(t);
      atual = '';
      continue;
    }
    atual += ch;
  }
  const ultimo = atual.trim();
  if (ultimo !== '') termos.push(ultimo);
  return termos;
}

function formatDateBr(d) {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = String(d.getFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

export function expandirAtalhoData(termo, agora = new Date()) {
  const upper = termo.trim().toUpperCase();
  if (upper === 'HOJE') return formatDateBr(agora);
  if (upper === 'ONTEM') {
    const ontem = new Date(agora);
    ontem.setDate(ontem.getDate() - 1);
    return formatDateBr(ontem);
  }
  return termo.trim();
}

export function termoParaTagParts(termoBruto, agora = new Date()) {
  const expandido = expandirAtalhoData(termoBruto, agora);
  if (expandido === '*') return { label: '*', valor: '*', tipo: '*', operador: '=' };
  const { operador, valor } = detectarOperador(expandido);
  return { label: expandido, valor, tipo: detectarTipoValor(valor), operador };
}

let tagIdSeq = 0;
export function criarTagId() {
  tagIdSeq += 1;
  return `tag-${tagIdSeq}-${Date.now()}`;
}

export function corPastelParaLabel(label) {
  let hash = 0;
  for (let i = 0; i < label.length; i += 1) hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  return `hsl(${hash % 360} 55% 82%)`;
}

export function processarTextoParaTags(texto, tagsExistentes, agora = new Date()) {
  const existentes = new Set(tagsExistentes.map((t) => t.label.toUpperCase()));
  const novas = [];
  dividirTermos(texto).forEach((termo) => {
    if (termo === '') return;
    const parts = termoParaTagParts(termo, agora);
    const key = parts.label.toUpperCase();
    if (existentes.has(key)) return;
    existentes.add(key);
    novas.push({
      id: criarTagId(),
      label: parts.label,
      valor: parts.valor,
      tipo: parts.tipo,
      operador: parts.operador,
      ativo: true,
      color: corPastelParaLabel(parts.label),
    });
  });
  return novas;
}

export function getListaTags(tags) {
  return tags.filter((t) => t.ativo).map((t) => ({
    valor: t.valor,
    tipo: t.tipo,
    operador: t.operador,
    ...(t.columnId ? { columnId: t.columnId } : {}),
  }));
}

export function tagsFromInitialLabels(labels, agora = new Date()) {
  const result = [];
  const seen = new Set();
  labels.forEach((label) => {
    const parts = termoParaTagParts(label, agora);
    const key = parts.label.toUpperCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push({
      id: criarTagId(),
      label: parts.label,
      valor: parts.valor,
      tipo: parts.tipo,
      operador: parts.operador,
      ativo: true,
      color: corPastelParaLabel(parts.label),
    });
  });
  return result;
}
