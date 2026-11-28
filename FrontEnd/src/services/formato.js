// Formatacao para exibicao. Fica num arquivo so para o Dashboard e os
// Relatorios mostrarem numero, dinheiro e data do mesmo jeito.

const MOEDA = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0
})

const NUMERO = new Intl.NumberFormat('pt-BR')

/** 1850000 -> "R$ 1.850.000". Null virando "—" evita "R$ NaN" na tela. */
export function moeda(valor) {
  if (valor === null || valor === undefined || Number.isNaN(Number(valor))) return '—'
  return MOEDA.format(Number(valor))
}

export function numero(valor) {
  if (valor === null || valor === undefined || Number.isNaN(Number(valor))) return '—'
  return NUMERO.format(Number(valor))
}

/** O Python ja manda o percentual pronto (ex.: 38.4), falta so o sinal. */
export function porcentagem(valor, casas = 1) {
  if (valor === null || valor === undefined || Number.isNaN(Number(valor))) return '—'
  return `${Number(valor).toFixed(casas).replace('.', ',')}%`
}

/** "2025-03" -> "mar/25", para caber no eixo do grafico. */
export function mesCurto(mes) {
  if (!mes) return '—'

  const [ano, numeroDoMes] = String(mes).split('-')
  const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
  const nome = nomes[Number(numeroDoMes) - 1] || mes

  return `${nome}/${String(ano).slice(2)}`
}

/** ISO do backend (LocalDateTime ou LocalDate) -> dd/mm/aaaa. */
export function data(iso) {
  if (!iso) return '—'

  const somenteData = String(iso).slice(0, 10)
  const [ano, mes, dia] = somenteData.split('-')

  if (!ano || !mes || !dia) return String(iso)

  return `${dia}/${mes}/${ano}`
}
