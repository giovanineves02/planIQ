<template>
  <div class="min-h-screen bg-[#030D24] text-white">
    <Sidebar />

    <main class="min-w-0 ml-60 px-6 py-9 lg:px-10">
      <div class="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p class="mb-3 text-[10px] font-semibold uppercase tracking-[0.28em] text-[#22D3EE]">Análises</p>
          <h1 class="text-3xl font-bold tracking-tight text-white md:text-4xl">Relatórios</h1>
          <p class="mt-3 max-w-2xl text-sm leading-6 text-[#6E8DCE]">
            Histórico das planilhas enviadas e a carteira de clientes gravada no banco.
          </p>
        </div>

        <button
          type="button"
          :disabled="painel.carregando"
          class="cursor-pointer rounded-lg border border-[#2250A5] px-4 py-2 text-xs font-semibold text-[#93B8FF] transition-colors hover:border-[#22D3EE] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
          @click="painel.carregarRelatorios"
        >
          {{ painel.carregando ? 'Atualizando...' : 'Atualizar' }}
        </button>
      </div>

      <p
        v-if="painel.erro"
        class="rounded-xl border border-red-400/30 bg-red-500/10 px-6 py-4 text-sm text-red-300"
      >
        {{ painel.erro }}
      </p>

      <template v-else>
        <div class="grid gap-4 sm:grid-cols-3">
          <CardIndicador label="Planilhas enviadas" :value="numero(painel.lotes.length)" />
          <CardIndicador label="Linhas válidas" :value="numero(painel.totalLinhasValidas)" />
          <CardIndicador label="Linhas recusadas" :value="numero(painel.totalLinhasRecusadas)" />
        </div>

        <!-- Histórico de lotes: GET /api/upload -->
        <section class="mt-4 overflow-hidden rounded-xl border border-[#1A3972] bg-[#081333]/90 shadow-[0_18px_50px_rgba(0,0,0,0.12)]">
          <div class="border-b border-[#172B5A] px-6 py-5 sm:px-8">
            <h2 class="text-base font-semibold text-white">Planilhas processadas</h2>
            <p class="mt-1 text-xs text-[#5B80B8]">Um registro por arquivo importado.</p>
          </div>

          <div v-if="painel.lotes.length" class="overflow-x-auto">
            <table class="min-w-full text-left text-xs">
              <thead class="bg-[#061536] text-[10px] uppercase tracking-wider text-[#6E8DCE]">
                <tr>
                  <th class="px-6 py-3 font-medium">Arquivo</th>
                  <th class="px-6 py-3 font-medium">Enviado em</th>
                  <th class="px-6 py-3 font-medium">Por</th>
                  <th class="px-6 py-3 font-medium">Recebidas</th>
                  <th class="px-6 py-3 font-medium">Válidas</th>
                  <th class="px-6 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="lote in painel.lotes"
                  :key="lote.id"
                  class="border-t border-[#172B5A] text-[#93B8FF] transition-colors hover:bg-[#0A1D45]"
                >
                  <td class="px-6 py-3 text-[#E8F0FE]" :title="lote.mensagem">{{ lote.arquivo }}</td>
                  <td class="whitespace-nowrap px-6 py-3">{{ data(lote.enviadoEm) }}</td>
                  <td class="px-6 py-3">{{ lote.enviadoPor || '—' }}</td>
                  <td class="px-6 py-3">{{ numero(lote.linhasRecebidas) }}</td>
                  <td class="px-6 py-3">{{ numero(lote.linhasValidas) }}</td>
                  <td class="px-6 py-3">
                    <span
                      class="whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-wide"
                      :class="classeDoStatus(lote.status)"
                    >
                      {{ lote.status }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <p v-else class="px-6 py-10 text-center text-sm text-[#6E8DCE]">
            Nenhuma planilha enviada ainda.
          </p>
        </section>

        <!-- Carteira: GET /api/clientes -->
        <section class="mt-4 overflow-hidden rounded-xl border border-[#1A3972] bg-[#081333]/90 shadow-[0_18px_50px_rgba(0,0,0,0.12)]">
          <div class="flex flex-col justify-between gap-3 border-b border-[#172B5A] px-6 py-5 sm:flex-row sm:items-center sm:px-8">
            <div>
              <h2 class="text-base font-semibold text-white">Carteira de clientes</h2>
              <p class="mt-1 text-xs text-[#5B80B8]">Clientes gravados pelo último lote processado.</p>
            </div>
            <span v-if="painel.clientes.length" class="text-[10px] uppercase tracking-[0.18em] text-[#5B80B8]">
              {{ numero(painel.clientes.length) }} registros
            </span>
          </div>

          <div v-if="painel.clientes.length" class="overflow-x-auto">
            <table class="min-w-full text-left text-xs">
              <thead class="bg-[#061536] text-[10px] uppercase tracking-wider text-[#6E8DCE]">
                <tr>
                  <th class="px-6 py-3 font-medium">Código</th>
                  <th class="px-6 py-3 font-medium">Cliente</th>
                  <th class="px-6 py-3 font-medium">Consultor</th>
                  <th class="px-6 py-3 font-medium">Segmento</th>
                  <th class="px-6 py-3 font-medium">Nível</th>
                  <th class="px-6 py-3 font-medium">Faturamento</th>
                  <th class="px-6 py-3 font-medium">Cidade</th>
                  <th class="px-6 py-3 font-medium">Serviços</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="cliente in painel.clientes"
                  :key="cliente.id"
                  class="border-t border-[#172B5A] text-[#93B8FF] transition-colors hover:bg-[#0A1D45]"
                >
                  <td class="whitespace-nowrap px-6 py-3 font-mono text-[#E8F0FE]">{{ cliente.codigo }}</td>
                  <td class="px-6 py-3 text-[#E8F0FE]">{{ cliente.nome }}</td>
                  <td class="whitespace-nowrap px-6 py-3">{{ cliente.consultor || '—' }}</td>
                  <td class="whitespace-nowrap px-6 py-3">{{ cliente.segmento }}</td>
                  <td class="px-6 py-3">{{ cliente.nivel }}</td>
                  <td class="whitespace-nowrap px-6 py-3">{{ moeda(cliente.faturamento) }}</td>
                  <td class="whitespace-nowrap px-6 py-3">
                    {{ cliente.cidade || '—' }}<span v-if="cliente.uf">/{{ cliente.uf }}</span>
                  </td>
                  <td class="px-6 py-3">{{ (cliente.servicos || []).join(', ') || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <p v-else class="px-6 py-10 text-center text-sm text-[#6E8DCE]">
            Nenhum cliente gravado ainda. O ETL grava a carteira quando o lote é processado.
          </p>
        </section>
      </template>
    </main>
  </div>
</template>

<script setup>
import { onMounted } from 'vue'
import Sidebar from '../components/Sidebar.vue'
import CardIndicador from '../components/CardIndicador.vue'
import { usePainelStore } from '../store/painelStore'
import { data, moeda, numero } from '../services/formato'

const painel = usePainelStore()

onMounted(painel.carregarRelatorios)

// Status vem do backend como texto (ver UploadLote): PROCESSADO, ERRO,
// AGUARDANDO_ETL, PROCESSANDO.
function classeDoStatus(status) {
  if (status === 'PROCESSADO') return 'bg-[#22D3B4]/15 text-[#22D3B4]'
  if (status === 'ERRO') return 'bg-red-500/15 text-red-300'
  return 'bg-[#F5A623]/15 text-[#F5A623]'
}
</script>
