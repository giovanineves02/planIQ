// Dados que vem do backend para o Dashboard e para os Relatorios.
//
// Tres endpoints, um store: as duas telas mostram recortes do mesmo lote
// processado, e separar em dois stores duplicaria o estado de carregamento.

import { defineStore } from 'pinia'
import api, { mensagemDoErro } from '../services/api'

export const usePainelStore = defineStore('painel', {
  state: () => ({
    // GET /api/dashboard devolve { lote, resultado }. O "resultado" e o JSON
    // que o Python gravou (ver analytics-python/analise.py, funcao calcular).
    lote: null,
    resultado: null,

    lotes: [],      // GET /api/upload  - historico de planilhas enviadas
    clientes: [],   // GET /api/clientes - carteira do ultimo lote

    carregando: false,
    erro: ''
  }),

  getters: {
    // O backend devolve { lote: null, resultado: null } quando ainda nao
    // existe lote PROCESSADO - ou seja, ninguem enviou planilha ainda.
    semDados: (state) => !state.resultado,

    resumo: (state) => state.resultado?.resumo || {},
    porSegmento: (state) => state.resultado?.porSegmento || [],
    porNivel: (state) => state.resultado?.porNivel || [],
    porConsultor: (state) => state.resultado?.porConsultor || [],
    porServico: (state) => state.resultado?.porServico || [],
    porMes: (state) => state.resultado?.porMes || [],
    topClientes: (state) => state.resultado?.topClientes || [],
    insights: (state) => state.resultado?.insights || [],
    qualidade: (state) => state.resultado?.qualidade || {},
    boxplot: (state) => state.resultado?.boxplot || {},
    correlacao: (state) => state.resultado?.correlacao || {},
    intervaloConfianca: (state) => state.resultado?.intervaloConfianca || {},

    // Somatorios do historico, para os indicadores dos Relatorios.
    totalLinhasValidas: (state) =>
      state.lotes.reduce((soma, lote) => soma + (lote.linhasValidas || 0), 0),

    totalLinhasRecusadas: (state) =>
      state.lotes.reduce(
        (soma, lote) => soma + ((lote.linhasRecebidas || 0) - (lote.linhasValidas || 0)),
        0
      )
  },

  actions: {
    /** GET /api/dashboard: o ultimo lote processado e suas estatisticas. */
    async carregarDashboard() {
      this.carregando = true
      this.erro = ''

      try {
        const { data } = await api.get('/api/dashboard')
        this.lote = data.lote
        this.resultado = data.resultado
      } catch (erro) {
        this.erro = mensagemDoErro(erro, 'Não foi possível carregar o painel.')
      } finally {
        this.carregando = false
      }
    },

    /** GET /api/upload e GET /api/clientes, para a tela de Relatorios. */
    async carregarRelatorios() {
      this.carregando = true
      this.erro = ''

      try {
        // Em paralelo: sao independentes e a tela precisa dos dois.
        const [historico, carteira] = await Promise.all([
          api.get('/api/upload'),
          api.get('/api/clientes')
        ])

        this.lotes = historico.data
        this.clientes = carteira.data
      } catch (erro) {
        this.erro = mensagemDoErro(erro, 'Não foi possível carregar os relatórios.')
      } finally {
        this.carregando = false
      }
    }
  }
})
