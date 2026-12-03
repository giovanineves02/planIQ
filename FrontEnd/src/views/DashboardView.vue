<template>
  <div class="min-h-screen bg-[#030d24] text-slate-100">
    <Sidebar />

    <div class="mx-auto ml-60 w-full min-w-0 max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <!-- ================================================= -->
      <!-- CABEÇALHO                                         -->
      <!-- ================================================= -->
      <header class="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold text-white sm:text-3xl">Dashboard</h1>
          <p class="mt-1 text-sm text-slate-400">
            <template v-if="painel.lote">
              {{ painel.lote.arquivo }} · processado em {{ data(painel.lote.enviadoEm) }}
            </template>
            <template v-else>Base de clientes CTI</template>
          </p>
        </div>

        <button
          type="button"
          :disabled="painel.carregando"
          class="cursor-pointer rounded-lg border border-blue-900/60 px-4 py-2 text-xs font-semibold text-[#93B8FF] transition-colors hover:border-cyan-400/60 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
          @click="painel.carregarDashboard"
        >
          {{ painel.carregando ? 'Atualizando...' : 'Atualizar' }}
        </button>
      </header>

      <!-- ================================================= -->
      <!-- ESTADOS: erro / carregando / vazio                -->
      <!-- ================================================= -->
      <p
        v-if="painel.erro"
        class="rounded-2xl border border-red-400/30 bg-red-500/10 px-6 py-4 text-sm text-red-300"
      >
        {{ painel.erro }}
      </p>

      <p
        v-else-if="painel.carregando && painel.semDados"
        class="rounded-2xl border border-blue-900/40 bg-[#071332] px-6 py-10 text-center text-sm text-slate-400"
      >
        Carregando os dados do último lote...
      </p>

      <section
        v-else-if="painel.semDados"
        class="rounded-2xl border border-blue-900/40 bg-[#071332] px-6 py-12 text-center"
      >
        <h2 class="text-lg font-bold text-white">Nenhuma planilha processada ainda</h2>
        <p class="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-400">
          O painel mostra as estatísticas do último lote que o ETL em Python concluiu.
          Envie uma planilha para gerar os primeiros insights.
        </p>
        <RouterLink
          to="/upload"
          class="mt-6 inline-block rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#22D3EE] hover:text-[#030D24]"
        >
          Importar planilha
        </RouterLink>
      </section>

      <!-- ================================================= -->
      <!-- CONTEÚDO                                          -->
      <!-- ================================================= -->
      <template v-else>
        <!-- KPIs: número solto comunica melhor que gráfico -->
        <section class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <article
            v-for="kpi in kpis"
            :key="kpi.label"
            class="rounded-2xl border border-blue-900/40 bg-[#071332] p-5"
          >
            <p class="text-sm text-slate-400">{{ kpi.label }}</p>
            <p class="mt-2 text-3xl font-bold text-white">{{ kpi.valor }}</p>
            <p class="mt-2 text-xs font-medium text-cyan-400">{{ kpi.apoio }}</p>
          </article>
        </section>

        <!-- Insights: as frases que o Python gera. É o propósito do projeto. -->
        <section
          v-if="painel.insights.length"
          class="mt-6 rounded-2xl border border-blue-900/40 bg-[#071332] p-5 sm:p-6"
        >
          <h2 class="font-bold text-white">Insights estratégicos</h2>
          <p class="text-xs text-slate-400">Gerados pela análise em Python</p>

          <ul class="mt-5 space-y-3">
            <li
              v-for="(frase, indice) in painel.insights"
              :key="indice"
              class="flex gap-3 text-sm leading-6 text-slate-300"
            >
              <span class="mt-2 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-cyan-400" />
              {{ frase }}
            </li>
          </ul>
        </section>

        <section class="mt-6 grid gap-4 lg:grid-cols-[2fr_1fr]">
          <!-- Contratações por mês: uma série só. Duas escalas no mesmo eixo
               (clientes e acumulado) distorceriam a leitura, então o acumulado
               aparece no tooltip, não como segunda linha. -->
          <article class="rounded-2xl border border-blue-900/40 bg-[#071332] p-5 sm:p-6">
            <h2 class="font-bold text-white">Contratações por mês</h2>
            <p class="text-xs text-slate-400">Clientes que entraram em cada mês</p>

            <div class="mt-6 flex h-48 items-end gap-[2px]">
              <div
                v-for="mes in painel.porMes"
                :key="mes.mes"
                class="group relative flex h-full flex-1 items-end"
                :title="`${mesCurto(mes.mes)}: ${mes.clientes} cliente(s) · ${moeda(mes.faturamento)} · acumulado ${mes.acumulado}`"
              >
                <div
                  class="w-full rounded-t bg-[#3987e5] transition-colors group-hover:bg-[#22D3EE]"
                  :style="{ height: alturaDaBarra(mes.clientes, maiorMes) }"
                />
              </div>
            </div>

            <div class="mt-2 flex gap-[2px] text-[10px] text-slate-500">
              <span v-for="mes in painel.porMes" :key="mes.mes" class="flex-1 truncate text-center">
                {{ mesCurto(mes.mes) }}
              </span>
            </div>
          </article>

          <!-- Distribuição por nível: 3 partes de um todo -->
          <article class="rounded-2xl border border-blue-900/40 bg-[#071332] p-5 sm:p-6">
            <h2 class="font-bold text-white">Distribuição por nível</h2>

            <div class="mt-4 flex justify-center">
              <svg viewBox="0 0 120 120" class="h-32 w-32 -rotate-90" role="img"
                aria-label="Proporção de clientes por nível">
                <circle
                  v-for="fatia in donut"
                  :key="fatia.nivel"
                  cx="60"
                  cy="60"
                  :r="raio"
                  fill="none"
                  :stroke="fatia.cor"
                  stroke-width="14"
                  :stroke-dasharray="`${fatia.comprimento} ${circunferencia}`"
                  :stroke-dashoffset="fatia.offset"
                />
              </svg>
            </div>

            <!-- Legenda com valor: a identidade nunca depende só da cor -->
            <ul class="mt-4 space-y-3">
              <li
                v-for="nivel in painel.porNivel"
                :key="nivel.nivel"
                class="flex items-center justify-between text-sm"
              >
                <span class="flex items-center gap-2 text-slate-300">
                  <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: corDoNivel(nivel.nivel) }" />
                  Nível {{ nivel.nivel }}
                </span>
                <span class="font-semibold text-white">
                  {{ nivel.clientes }}
                  <span class="ml-1 text-xs font-normal text-slate-400">
                    {{ porcentagem(nivel.percentual) }}
                  </span>
                </span>
              </li>
            </ul>
          </article>
        </section>

        <!-- Por segmento: a pergunta central do projeto -->
        <section class="mt-6 overflow-hidden rounded-2xl border border-blue-900/40 bg-[#071332]">
          <header class="border-b border-blue-900/40 p-4 sm:p-5">
            <h2 class="font-bold text-white">Retorno por segmento</h2>
            <p class="text-xs text-slate-400">
              Ordenado por participação no faturamento — responde "qual segmento traz mais retorno?"
            </p>
          </header>

          <div class="overflow-x-auto">
            <table class="min-w-full text-sm">
              <thead class="bg-[#030d24]">
                <tr>
                  <th class="whitespace-nowrap px-4 py-3 text-left font-semibold text-slate-300">Segmento</th>
                  <th class="whitespace-nowrap px-4 py-3 text-left font-semibold text-slate-300">Clientes</th>
                  <th class="whitespace-nowrap px-4 py-3 text-left font-semibold text-slate-300">Faturamento</th>
                  <th class="whitespace-nowrap px-4 py-3 text-left font-semibold text-slate-300">Média</th>
                  <th class="whitespace-nowrap px-4 py-3 text-left font-semibold text-white">% do faturamento</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="segmento in segmentosPorFaturamento"
                  :key="segmento.segmento"
                  class="border-t border-blue-900/40"
                >
                  <td class="whitespace-nowrap px-4 py-3 font-semibold text-white">{{ segmento.segmento }}</td>
                  <td class="whitespace-nowrap px-4 py-3 text-slate-300">{{ segmento.clientes }}</td>
                  <td class="whitespace-nowrap px-4 py-3 text-slate-300">{{ moeda(segmento.faturamentoTotal) }}</td>
                  <td class="whitespace-nowrap px-4 py-3 text-slate-300">{{ moeda(segmento.media) }}</td>
                  <td class="px-4 py-3">
                    <div class="flex items-center gap-3">
                      <div class="h-1.5 w-24 overflow-hidden rounded-full bg-[#030d24]">
                        <div
                          class="h-full rounded-full bg-[#3987e5]"
                          :style="{ width: `${segmento.percentualFaturamento}%` }"
                        />
                      </div>
                      <span class="whitespace-nowrap text-cyan-400">
                        {{ porcentagem(segmento.percentualFaturamento) }}
                      </span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="mt-6 grid gap-4 lg:grid-cols-2">
          <!-- Maiores clientes -->
          <article class="overflow-hidden rounded-2xl border border-blue-900/40 bg-[#071332]">
            <header class="border-b border-blue-900/40 p-4 sm:p-5">
              <h2 class="font-bold text-white">Maiores clientes</h2>
              <p class="text-xs text-slate-400">Top 5 por faturamento anual</p>
            </header>

            <ul class="divide-y divide-blue-900/40">
              <li
                v-for="cliente in painel.topClientes"
                :key="cliente.codigo"
                class="flex items-center justify-between gap-4 px-4 py-3 sm:px-5"
              >
                <div class="min-w-0">
                  <p class="truncate text-sm font-semibold text-white">{{ cliente.nome }}</p>
                  <p class="truncate text-xs text-slate-400">
                    {{ cliente.codigo }} · {{ cliente.segmento }} · nível {{ cliente.nivel }}
                  </p>
                </div>
                <span class="whitespace-nowrap text-sm font-semibold text-cyan-400">
                  {{ moeda(cliente.faturamento) }}
                </span>
              </li>
            </ul>
          </article>

          <!-- Serviços mais contratados -->
          <article class="rounded-2xl border border-blue-900/40 bg-[#071332] p-5 sm:p-6">
            <h2 class="font-bold text-white">Serviços mais contratados</h2>
            <p class="text-xs text-slate-400">Presença na carteira</p>

            <ul class="mt-5 space-y-4">
              <li v-for="servico in painel.porServico" :key="servico.servico">
                <div class="flex items-baseline justify-between gap-3 text-sm">
                  <span class="truncate text-slate-300">{{ servico.servico }}</span>
                  <span class="whitespace-nowrap font-semibold text-white">
                    {{ servico.contratos }}
                    <span class="ml-1 text-xs font-normal text-slate-400">
                      {{ porcentagem(servico.percentual) }}
                    </span>
                  </span>
                </div>
                <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#030d24]">
                  <div
                    class="h-full rounded-full bg-[#3987e5]"
                    :style="{ width: `${servico.percentual}%` }"
                  />
                </div>
              </li>
            </ul>
          </article>
        </section>

        <!-- Estatística das aulas: boxplot, intervalo de confiança, correlação -->
        <section class="mt-6 grid gap-4 lg:grid-cols-3">
          <article class="rounded-2xl border border-blue-900/40 bg-[#071332] p-5 sm:p-6">
            <h2 class="font-bold text-white">Dispersão do faturamento</h2>
            <dl class="mt-4 space-y-2 text-sm">
              <div class="flex justify-between">
                <dt class="text-slate-400">1º quartil</dt>
                <dd class="text-slate-200">{{ moeda(painel.boxplot.q1) }}</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-slate-400">Mediana</dt>
                <dd class="text-slate-200">{{ moeda(painel.boxplot.mediana) }}</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-slate-400">3º quartil</dt>
                <dd class="text-slate-200">{{ moeda(painel.boxplot.q3) }}</dd>
              </div>
              <div class="flex justify-between border-t border-blue-900/40 pt-2">
                <dt class="text-slate-400">Outliers</dt>
                <dd class="font-semibold text-cyan-400">
                  {{ (painel.boxplot.outliers || []).length }} cliente(s)
                </dd>
              </div>
            </dl>
          </article>

          <article class="rounded-2xl border border-blue-900/40 bg-[#071332] p-5 sm:p-6">
            <h2 class="font-bold text-white">Intervalo de confiança</h2>
            <p class="text-xs text-slate-400">95% para a média do faturamento</p>
            <p class="mt-4 text-lg font-bold text-white">
              {{ moeda(painel.intervaloConfianca.de) }}
            </p>
            <p class="text-xs text-slate-500">até</p>
            <p class="text-lg font-bold text-white">
              {{ moeda(painel.intervaloConfianca.ate) }}
            </p>
            <p class="mt-3 text-xs text-slate-400">
              margem de {{ moeda(painel.intervaloConfianca.margem) }}
            </p>
          </article>

          <article class="rounded-2xl border border-blue-900/40 bg-[#071332] p-5 sm:p-6">
            <h2 class="font-bold text-white">Correlação</h2>
            <p class="text-xs text-slate-400">Serviços contratados × faturamento</p>
            <p class="mt-4 font-mono text-3xl font-bold text-white">
              {{ painel.correlacao.pearson ?? '—' }}
            </p>
            <p class="mt-3 text-xs leading-5 text-slate-400">
              {{ painel.correlacao.interpretacao || 'Dados insuficientes para calcular a correlação.' }}
            </p>
          </article>
        </section>

        <!-- Qualidade do lote: mostra o valor do tratamento -->
        <section class="mt-6 rounded-2xl border border-blue-900/40 bg-[#071332] p-5 sm:p-6">
          <h2 class="font-bold text-white">Qualidade da importação</h2>
          <p class="text-xs text-slate-400">O que o tratamento corrigiu neste lote</p>

          <div class="mt-5 grid gap-5 sm:grid-cols-3 lg:grid-cols-5">
            <div v-for="item in qualidade" :key="item.label">
              <p class="text-2xl font-bold text-white">{{ item.valor }}</p>
              <p class="mt-1 text-xs text-slate-400">{{ item.label }}</p>
            </div>
          </div>

          <p
            v-if="(painel.qualidade.avisos || []).length"
            class="mt-5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs leading-5 text-amber-200/90"
          >
            {{ painel.qualidade.avisos.join(' · ') }}
          </p>
        </section>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import { usePainelStore } from '../store/painelStore'
import { data, moeda, mesCurto, numero, porcentagem } from '../services/formato'

const painel = usePainelStore()

onMounted(painel.carregarDashboard)

// =====================================================
// KPIs
// =====================================================
const kpis = computed(() => {
  const resumo = painel.resumo

  return [
    {
      label: 'Clientes na carteira',
      valor: numero(resumo.totalClientes),
      apoio: `${numero(resumo.consultores)} consultor(es)`
    },
    {
      label: 'Faturamento total',
      valor: moeda(resumo.faturamentoTotal),
      apoio: `mediana ${moeda(resumo.mediana)}`
    },
    {
      label: 'Faturamento médio',
      valor: moeda(resumo.media),
      apoio: `desvio ${moeda(resumo.desvioPadrao)}`
    },
    {
      label: 'Segmento mais frequente',
      valor: resumo.segmentoMaisFrequente || '—',
      apoio: `nível ${resumo.nivelMaisFrequente || '—'} predomina`
    }
  ]
})

const qualidade = computed(() => {
  const q = painel.qualidade

  return [
    { label: 'linhas recebidas', valor: numero(q.linhasRecebidas) },
    { label: 'clientes gravados', valor: numero(q.linhasGravadas ?? q.linhasValidas) },
    // Entrou na base, mas com algum campo vazio (nível fora de A/B/C, data
    // impossível, faturamento em branco). Antes a linha era recusada.
    { label: 'linhas ajustadas', valor: numero(q.linhasAjustadas) },
    // Só quem tem faturamento entra nas médias - ver so_analisaveis no Python.
    { label: 'linhas analisadas', valor: numero(q.linhasAnalisadas ?? q.linhasValidas) },
    { label: 'linhas recusadas', valor: numero(q.linhasInvalidas) },
    { label: 'segmentos corrigidos', valor: numero(q.correcoesSegmento) },
    { label: 'nomes corrigidos', valor: numero(q.correcoesConsultor) }
  ]
})

// =====================================================
// GRÁFICO DE BARRAS (contratações por mês)
// =====================================================
const maiorMes = computed(() =>
  painel.porMes.reduce((maior, mes) => Math.max(maior, mes.clientes), 0)
)

// Barra de valor 0 ganha 2px para continuar visível como "mês sem contratação".
function alturaDaBarra(valor, maior) {
  if (!maior) return '2px'
  const altura = (valor / maior) * 100
  return altura > 0 ? `${altura}%` : '2px'
}

// =====================================================
// DONUT (distribuição por nível)
// =====================================================
// Cores validadas para fundo escuro (os três primeiros slots da paleta de
// referência): passam banda de luminosidade, piso de croma, separação para
// daltonismo e contraste contra a superfície do card.
// A cor segue o NÍVEL, nunca a posição na lista.
const CORES_POR_NIVEL = {
  A: '#3987e5',
  B: '#199e70',
  C: '#d95926'
}

function corDoNivel(nivel) {
  return CORES_POR_NIVEL[nivel] || '#64748b'
}

const raio = 52
const circunferencia = 2 * Math.PI * raio

const donut = computed(() => {
  const total = painel.porNivel.reduce((soma, nivel) => soma + nivel.clientes, 0)

  if (!total) return []

  let acumulado = 0

  return painel.porNivel.map((nivel) => {
    const fracao = nivel.clientes / total
    // -2 abre um respiro de 2px entre as fatias, para elas não se encostarem.
    const comprimento = Math.max(fracao * circunferencia - 2, 0)
    const offset = -acumulado * circunferencia

    acumulado += fracao

    return { nivel: nivel.nivel, cor: corDoNivel(nivel.nivel), comprimento, offset }
  })
})

// =====================================================
// ORDENAÇÃO POR RETORNO
// =====================================================
// O Python ordena por quantidade de clientes; aqui a pergunta é de retorno,
// então reordenamos por participação no faturamento (sem mutar o array do store).
const segmentosPorFaturamento = computed(() =>
  [...painel.porSegmento].sort(
    (a, b) => (b.percentualFaturamento || 0) - (a.percentualFaturamento || 0)
  )
)
</script>
