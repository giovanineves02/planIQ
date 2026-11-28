import { defineStore } from 'pinia'
import * as XLSX from 'xlsx'
import api, { mensagemDoErro } from '../services/api'

/**
 * Variacoes de segmento que aparecem na planilha -> nome unico.
 *
 * E a MESMA lista do SEGMENTOS do BackEnd (ClienteValidacaoService) e do
 * analytics-python/limpeza.py. Mudou aqui, mude nos outros dois: senao uma
 * linha passa por uma camada e e recusada na seguinte.
 *
 * A chave ja esta sem acento, sem pontuacao e minuscula (ver chaveDoSegmento).
 */
const SEGMENTOS = {
  ind: 'Indústria',
  industria: 'Indústria',
  industrial: 'Indústria',
  com: 'Comércio',
  comercio: 'Comércio',
  serv: 'Serviços',
  servico: 'Serviços',
  servicos: 'Serviços',
  saude: 'Saúde',
  edu: 'Educação',
  educacao: 'Educação',
  tec: 'Tecnologia',
  ti: 'Tecnologia',
  tecnologia: 'Tecnologia'
}

/** "IND." -> "ind", "Indústria" -> "industria": sem acento, sem pontuacao. */
function chaveDoSegmento(texto) {
  return String(texto)
    .normalize('NFD')
    .toLowerCase()
    // Depois do NFD o acento virou caractere separado, e nao e a-z0-9:
    // esta linha tira acento e pontuacao de uma vez.
    .replace(/[^a-z0-9]/g, '')
}

/** Texto seguro: nunca undefined, sem espaco nas bordas nem espaco duplo. */
function texto(valor) {
  if (valor === null || valor === undefined) return ''
  return String(valor).trim().replace(/\s{2,}/g, ' ')
}

/**
 * Converte o que vier na coluna de data para o formato aaaa-mm-dd.
 *
 * Tres formatos chegam aqui, e o backend (LocalDate) so aceita o ISO:
 *   - numero: o Excel guarda data como quantidade de dias desde 1899-12-30;
 *   - "2025-01-15": ja esta certo, passa direto;
 *   - "15/02/2025": formato brasileiro, precisa inverter.
 *
 * A amostra em analytics-python/amostras/clientes.csv tem os dois formatos de
 * texto na MESMA coluna, entao os dois casos acontecem de verdade.
 */
function paraDataISO(valor) {
  if (valor === null || valor === undefined || valor === '') return null

  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    return montarISO(valor.getFullYear(), valor.getMonth() + 1, valor.getDate())
  }

  if (typeof valor === 'number') {
    // A propria lib converte o numero do Excel em dia/mes/ano. Preferimos isso
    // a fazer a conta a mao: montar um Date e ler o dia no fuso do navegador
    // pode devolver o dia anterior (no Brasil, UTC-3).
    const partes = XLSX.SSF?.parse_date_code?.(valor)
    if (partes?.y) return montarISO(partes.y, partes.m, partes.d)

    // Reserva, caso a lib mude: 25569 = dias entre 1899-12-30 e 1970-01-01.
    const data = new Date(Math.round((valor - 25569) * 86400000))
    return montarISO(data.getUTCFullYear(), data.getUTCMonth() + 1, data.getUTCDate())
  }

  const bruto = String(valor).trim()

  if (/^\d{4}-\d{2}-\d{2}$/.test(bruto)) return bruto

  const brasileiro = bruto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (brasileiro) {
    const [, dia, mes, ano] = brasileiro
    return montarISO(ano, mes, dia)
  }

  // Formato desconhecido: manda como veio. O backend recusa e explica o motivo
  // ("confira numeros e datas"), o que e melhor que inventar uma data aqui.
  return bruto
}

function montarISO(ano, mes, dia) {
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

/**
 * Converte faturamento para numero.
 *
 * Planilha brasileira escreve "1.850.000,00" (ponto de milhar, virgula
 * decimal), e o campo e Double no backend com validacao de @Positive.
 */
function paraNumero(valor) {
  if (typeof valor === 'number') return valor
  if (valor === null || valor === undefined || valor === '') return null

  const limpo = String(valor).replace(/[R$\s]/g, '')

  // Se tem virgula, ela e o separador decimal e o ponto e separador de milhar.
  const normalizado = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : limpo

  const numero = Number(normalizado)
  return Number.isFinite(numero) ? numero : null
}

/**
 * Traduz uma linha da planilha (snake_case) para o ClienteDTO (camelCase).
 *
 * Os nomes das colunas sao os do cabecalho da amostra:
 * codigo_cliente, nome_cliente, consultor, segmento, nivel_cliente,
 * faturamento_anual, servicos_contratados, data_contratacao, cidade, uf.
 */
function paraClienteDTO(linha) {
  return {
    codigoCliente: texto(linha.codigo_cliente).toUpperCase(),
    nomeCliente: texto(linha.nome_cliente),
    consultor: texto(linha.consultor),
    segmento: texto(linha.segmento),
    nivelCliente: texto(linha.nivel_cliente).toUpperCase(),
    faturamentoAnual: paraNumero(linha.faturamento_anual),
    servicosContratados: texto(linha.servicos_contratados),
    dataContratacao: paraDataISO(linha.data_contratacao),
    cidade: texto(linha.cidade),
    uf: texto(linha.uf).toUpperCase()
  }
}

export const useUploadStore = defineStore('upload', {
  // STATE: arquivo, dados lidos da planilha e resultado do envio.
  state: () => ({
    arquivo: null,
    dadosOriginais: [],
    dadosTratados: [],
    erro: '',
    enviando: false,
    lote: null,
    erroEnvio: ''
  }),

  // GETTERS: informações derivadas do state.
  getters: {
    totalLinhas: (state) => state.dadosTratados.length,

    totalColunas: (state) => {
      if (!state.dadosTratados.length) return 0
      return Object.keys(state.dadosTratados[0]).length
    },

    colunas: (state) => {
      if (!state.dadosTratados.length) return []
      return Object.keys(state.dadosTratados[0])
    },

    // Segmentos que o backend vai recusar (ele devolve 400 e nenhuma linha
    // entra). Mostrar antes evita a viagem perdida ate o servidor.
    segmentosDesconhecidos: (state) => {
      const fora = state.dadosTratados
        .map((linha) => texto(linha.segmento))
        .filter((segmento) => segmento && !SEGMENTOS[chaveDoSegmento(segmento)])

      return [...new Set(fora)]
    },

    podeEnviar: (state) => state.dadosTratados.length > 0 && !state.enviando
  },

  // ACTIONS: leitura, tratamento, envio e limpeza.
  actions: {
    async lerArquivo(file) {
      this.erro = ''
      this.arquivo = file
      this.dadosOriginais = []
      this.dadosTratados = []
      this.lote = null
      this.erroEnvio = ''

      if (!file) return

      const extensao = file.name.split('.').pop()?.toLowerCase()

      if (!['xlsx', 'xls', 'csv'].includes(extensao)) {
        this.erro = 'Formato inválido. Use XLSX, XLS ou CSV.'
        return
      }

      try {
        const buffer = await file.arrayBuffer()
        const workbook = XLSX.read(buffer, { type: 'array' })

        const nomePrimeiraAba = workbook.SheetNames[0]
        const worksheet = workbook.Sheets[nomePrimeiraAba]

        this.dadosOriginais = XLSX.utils.sheet_to_json(worksheet, {
          defval: ''
        })

        this.tratarDados()
      } catch (error) {
        console.error(error)
        this.erro = 'Não foi possível ler a planilha.'
      }
    },

    tratarDados() {
      // Tratamento de apresentação: deixa a prévia legível na tela.
      // A padronização que vale é a do backend e a do Python - este store não
      // tem a última palavra sobre o dado que vai para o banco.
      this.dadosTratados = this.dadosOriginais.map((linha) => {
        const novaLinha = {}

        for (const [chave, valor] of Object.entries(linha)) {
          if (typeof valor === 'string') {
            novaLinha[chave] = valor.trim()
          } else {
            novaLinha[chave] = valor
          }
        }

        if (typeof novaLinha.segmento === 'string') {
          const padronizado = SEGMENTOS[chaveDoSegmento(novaLinha.segmento)]
          novaLinha.segmento = padronizado || novaLinha.segmento
        }

        if (typeof novaLinha.nivel_cliente === 'string') {
          novaLinha.nivel_cliente = novaLinha.nivel_cliente.trim().toUpperCase()
        }

        return novaLinha
      })
    },

    /**
     * POST /api/upload: manda o lote para o Spring, que valida, grava e chama
     * o ETL em Python. A resposta e o LoteDTO, com o status do processamento.
     */
    async enviarParaBackend() {
      this.erroEnvio = ''
      this.lote = null

      if (!this.dadosTratados.length) {
        this.erroEnvio = 'Carregue uma planilha antes de enviar.'
        return false
      }

      this.enviando = true

      try {
        const { data } = await api.post('/api/upload', {
          arquivo: this.arquivo?.name || 'planilha.xlsx',
          // recebidas = quantas linhas a planilha tinha, antes de qualquer
          // descarte. O backend usa isso para calcular o que foi rejeitado.
          recebidas: this.dadosOriginais.length,
          clientes: this.dadosTratados.map(paraClienteDTO)
        })

        this.lote = data
        return true
      } catch (erro) {
        this.erroEnvio = mensagemDoErro(erro, 'Não foi possível enviar a planilha.')
        return false
      } finally {
        this.enviando = false
      }
    },

    limpar() {
      this.arquivo = null
      this.dadosOriginais = []
      this.dadosTratados = []
      this.erro = ''
      this.lote = null
      this.erroEnvio = ''
    }
  }
})
