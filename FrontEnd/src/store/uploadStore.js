import { defineStore } from 'pinia'
import * as XLSX from 'xlsx'
import api, { mensagemDoErro } from '../services/api'

/**
 * Variacoes de segmento que aparecem na planilha -> nome unico.
 *
 * ATENCAO: esta lista NAO e mais uma lista de segmentos permitidos. Ela serve
 * so para unificar sinonimos ("IND.", "Industria" e "INDÚSTRIA" sao a mesma
 * coisa). Segmento que nao esta aqui e aceito do mesmo jeito, apenas com a
 * escrita arrumada ("agro" -> "Agro").
 *
 * Antes a lista era fechada e qualquer segmento de fora derrubava a linha nas
 * tres camadas - e a propria amostra do projeto tem "Agro", que e um segmento
 * legitimo. Recusar a planilha por isso contraria a proposta do PlanIQ, que
 * existe para TRATAR a planilha preenchida a mao, nao para devolve-la.
 *
 * E a MESMA lista do SEGMENTOS do BackEnd (ClienteValidacaoService) e do
 * analytics-python/limpeza.py. Mudou aqui, mude nos outros dois.
 *
 * A chave ja esta sem acento, sem pontuacao e minuscula (ver normalizar).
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

/**
 * Nome oficial da coluna -> como a pessoa pode ter escrito o cabecalho.
 *
 * O codigo le a planilha por nome de coluna. Antes exigia exatamente o
 * snake_case da amostra (codigo_cliente, nivel_cliente), entao uma planilha
 * com "Código do Cliente" ou "Nível" chegava com TODAS as celulas vazias - e a
 * tela reclamava de campo vazio em cada linha, sem dizer que o problema era o
 * cabecalho. Numa planilha feita a mao, o cabecalho e justamente o que mais
 * varia.
 *
 * As variacoes abaixo ja estao normalizadas (minusculas, sem acento e com a
 * pontuacao virando espaco), igual ao que normalizar() devolve.
 */
const CABECALHOS = {
  codigo_cliente: ['codigo cliente', 'codigo', 'cod', 'cod cliente', 'codigo do cliente',
    'codigo planiq', 'id', 'id cliente', 'identificador'],
  nome_cliente: ['nome cliente', 'nome', 'nome do cliente', 'cliente', 'empresa',
    'nome empresa', 'nome da empresa', 'razao social'],
  consultor: ['consultor', 'consultora', 'responsavel', 'consultor responsavel',
    'vendedor', 'representante'],
  segmento: ['segmento', 'ramo', 'ramo de atividade', 'setor', 'area',
    'area de atuacao', 'segmento de atuacao'],
  nivel_cliente: ['nivel cliente', 'nivel', 'nivel do cliente', 'classe', 'categoria',
    'classificacao', 'porte'],
  faturamento_anual: ['faturamento anual', 'faturamento', 'faturamento r', 'receita',
    'receita anual', 'valor', 'valor anual'],
  servicos_contratados: ['servicos contratados', 'servicos', 'servico',
    'servico contratado', 'produtos', 'produtos contratados', 'contratos'],
  data_contratacao: ['data contratacao', 'data', 'data de contratacao', 'data contrato',
    'data do contrato', 'data inicio', 'inicio', 'data de inicio'],
  cidade: ['cidade', 'municipio', 'localidade'],
  uf: ['uf', 'estado', 'sigla', 'sigla do estado']
}

/**
 * Indice reverso do mapa acima: variacao -> nome oficial.
 *
 * Montado uma vez, no carregamento do modulo, em vez de a cada planilha.
 */
const COLUNA_OFICIAL = {}
for (const [oficial, variacoes] of Object.entries(CABECALHOS)) {
  COLUNA_OFICIAL[normalizar(oficial)] = oficial // "codigo_cliente" -> "codigo cliente"
  for (const variacao of variacoes) {
    COLUNA_OFICIAL[variacao] = oficial
  }
}

/**
 * "IND." -> "ind" | "Código do Cliente" -> "codigo do cliente".
 *
 * Minusculas, sem acento e com pontuacao virando espaco. E a mesma ideia do
 * simplificar() do limpeza.py, para as tres camadas enxergarem o mesmo texto.
 */
function normalizar(valor) {
  if (valor === null || valor === undefined) return ''

  return String(valor)
    .normalize('NFD')
    // Depois do NFD o acento e um caractere separado (U+0300-U+036F). Ele tem
    // de sair ANTES da troca por espaco: senao "Código" viraria "co digo" e
    // nenhuma coluna acentuada casaria com a lista de CABECALHOS.
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // Agora a pontuacao (e o _ do snake_case) vira espaco, separando palavras.
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Chave do segmento, sem os espacos: "IND." -> "ind", "saúde" -> "saude". */
function chaveDoSegmento(texto) {
  return normalizar(texto).replace(/ /g, '')
}

/** Texto seguro: nunca undefined, sem espaco nas bordas nem espaco duplo. */
function texto(valor) {
  if (valor === null || valor === undefined) return ''
  return String(valor).trim().replace(/\s{2,}/g, ' ')
}

/**
 * Renomeia as colunas da planilha para o nome oficial em snake_case.
 *
 * Coluna que nao reconhecemos e mantida como esta: ela aparece na previa (a
 * pessoa ve que o dado foi lido) e e simplesmente ignorada no envio.
 */
function renomearColunas(linha) {
  const nova = {}

  for (const [chave, valor] of Object.entries(linha)) {
    const oficial = COLUNA_OFICIAL[normalizar(chave)]
    // Se duas colunas caem no mesmo nome oficial, a primeira preenchida vence.
    if (oficial && (nova[oficial] === undefined || nova[oficial] === '')) {
      nova[oficial] = valor
    } else if (!oficial) {
      nova[chave] = valor
    }
  }

  return nova
}

/**
 * Converte o que vier na coluna de data para o formato aaaa-mm-dd.
 *
 * Tres formatos chegam aqui, e o backend (LocalDate) so aceita o ISO:
 *   - numero: o Excel guarda data como quantidade de dias desde 1899-12-30;
 *   - "2025-01-15": ja esta certo, passa direto;
 *   - "15/02/2025": formato brasileiro, precisa inverter.
 *
 * Data impossivel ("31/02/2026", que existe na amostra) devolve null: o campo
 * fica vazio e a linha segue. Antes isso derrubava a linha inteira.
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

  const iso = bruto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (iso) {
    const [, ano, mes, dia] = iso
    return dataReal(ano, mes, dia) ? montarISO(ano, mes, dia) : null
  }

  const brasileiro = bruto.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/)
  if (brasileiro) {
    const [, dia, mes, ano] = brasileiro
    return dataReal(ano, mes, dia) ? montarISO(ano, mes, dia) : null
  }

  // Formato que nao reconhecemos: melhor vazio que uma data inventada.
  return null
}

/** 31/02 nao existe: o Date "corrige" para 03/03, entao conferimos o dia. */
function dataReal(ano, mes, dia) {
  const d = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)))

  return d.getUTCFullYear() === Number(ano)
    && d.getUTCMonth() === Number(mes) - 1
    && d.getUTCDate() === Number(dia)
}

function montarISO(ano, mes, dia) {
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

/**
 * Converte faturamento para numero.
 *
 * Planilha brasileira escreve "1.850.000,00" (ponto de milhar, virgula
 * decimal); a amostra tambem tem "R$ 2.300.000,00" e "940.000".
 */
function paraNumero(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null
  if (valor === null || valor === undefined || valor === '') return null

  const limpo = String(valor).replace(/[R$\s]/gi, '')

  if (!/^-?[\d.,]+$/.test(limpo)) return null

  // Se tem virgula, ela e o separador decimal e o ponto e separador de milhar.
  const normalizado = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : limpo.replace(/\.(?=\d{3}(\D|$))/g, '') // "940.000" e milhar, "940.5" nao

  const numero = Number(normalizado)
  return Number.isFinite(numero) ? numero : null
}

/** Palavras que acompanham o nivel e nao fazem parte dele: "Nível A" -> "A". */
const PALAVRAS_DE_NIVEL = ['nivel', 'classe', 'categoria', 'cliente', 'tipo', 'porte']

/**
 * Nivel do cliente: A, B ou C - ou "" quando nao da para saber.
 *
 * Aceita "a", "Nível A" e "Classe B". Valor que nao cai em A/B/C (o "D" da
 * amostra, por exemplo) devolve "": o cliente entra como nao classificado, em
 * vez de a linha ser recusada. Inventar um nivel seria pior que deixar vazio,
 * porque o nivel alimenta a analise por carteira.
 */
function paraNivel(valor) {
  const bruto = normalizar(valor)
  if (!bruto) return ''

  const sobra = bruto
    .split(' ')
    .filter((parte) => !PALAVRAS_DE_NIVEL.includes(parte))
    .join('')

  return /^[abc]$/.test(sobra) ? sobra.toUpperCase() : ''
}

/** Segmento com a escrita arrumada: sinonimo conhecido ou Title Case. */
function paraSegmento(valor) {
  const limpo = texto(valor)
  if (!limpo) return ''

  const conhecido = SEGMENTOS[chaveDoSegmento(limpo)]
  if (conhecido) return conhecido

  // Desconhecido: aceita, so arruma as maiusculas ("agro" -> "Agro").
  return limpo
    .toLocaleLowerCase('pt-BR')
    .split(' ')
    .map((p) => (p ? p[0].toLocaleUpperCase('pt-BR') + p.slice(1) : p))
    .join(' ')
}

/**
 * Traduz uma linha da planilha (snake_case) para o ClienteDTO (camelCase).
 *
 * Campo que nao deu para aproveitar vai vazio/null, e nao derruba a linha - o
 * backend e o Python aceitam e registram o ajuste no relatorio do lote.
 */
function paraClienteDTO(linha) {
  return {
    codigoCliente: texto(linha.codigo_cliente).toUpperCase(),
    nomeCliente: texto(linha.nome_cliente),
    consultor: texto(linha.consultor),
    segmento: paraSegmento(linha.segmento),
    nivelCliente: paraNivel(linha.nivel_cliente),
    faturamentoAnual: paraNumero(linha.faturamento_anual),
    servicosContratados: texto(linha.servicos_contratados),
    dataContratacao: paraDataISO(linha.data_contratacao),
    cidade: texto(linha.cidade),
    uf: texto(linha.uf).toUpperCase()
  }
}

/**
 * O que foi ajustado nesta linha - lista vazia quando ela veio limpa.
 *
 * Isto NAO recusa mais a linha: e um relatorio do que o sistema arrumou ou
 * deixou vazio, para a pessoa saber o que olhar na planilha depois. O unico
 * caso que ainda impede o envio da linha e a falta de codigo (ver
 * analiseDoLote): sem codigo nao existe registro para gravar.
 */
function ajustesDaLinha(dto, original) {
  const avisos = []

  if (!dto.nomeCliente) avisos.push('nome vazio — usamos o código como nome')
  if (!dto.consultor) avisos.push('consultor vazio')
  if (!dto.segmento) avisos.push('segmento vazio')
  if (!dto.nivelCliente) {
    const bruto = texto(original.nivel_cliente)
    avisos.push(bruto
      ? `nível "${bruto}" não é A, B ou C — entrou como não classificado`
      : 'nível vazio — entrou como não classificado')
  }
  if (dto.faturamentoAnual === null && texto(original.faturamento_anual)) {
    avisos.push(`faturamento "${texto(original.faturamento_anual)}" não é um número`)
  } else if (dto.faturamentoAnual === null) {
    avisos.push('faturamento vazio')
  } else if (dto.faturamentoAnual < 0) {
    avisos.push('faturamento negativo — ficou vazio')
  }
  if (!dto.servicosContratados) avisos.push('serviços contratados vazio')
  if (!dto.dataContratacao) {
    const bruto = texto(original.data_contratacao)
    avisos.push(bruto ? `data "${bruto}" não existe no calendário` : 'data de contratação vazia')
  }
  if (dto.uf && !/^[A-Za-z]{2}$/.test(dto.uf)) avisos.push(`UF "${dto.uf}" não tem duas letras`)

  return avisos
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

    /**
     * Colunas obrigatorias que nao achamos no cabecalho da planilha.
     *
     * E o aviso mais importante da tela: se o cabecalho nao casa, todas as
     * celulas chegam vazias e a planilha parece inteira errada. Dizer "nao
     * encontrei a coluna de faturamento" resolve em um minuto o que antes
     * aparecia como trinta linhas com erro.
     */
    colunasAusentes: (state) => {
      if (!state.dadosTratados.length) return []

      const presentes = new Set(Object.keys(state.dadosTratados[0]))

      // Cidade e UF sao opcionais (igual ao OBRIGATORIAS do limpeza.py).
      return Object.keys(CABECALHOS)
        .filter((coluna) => !['cidade', 'uf'].includes(coluna))
        .filter((coluna) => !presentes.has(coluna))
    },

    // Segmentos que nao estao na lista de sinonimos. Nao e mais um erro: a
    // linha vai para o banco do mesmo jeito, so informamos que o nome entrou
    // como foi escrito.
    segmentosNovos: (state) => {
      const novos = state.dadosTratados
        .map((linha) => texto(linha.segmento))
        .filter((segmento) => segmento && !SEGMENTOS[chaveDoSegmento(segmento)])
        .map((segmento) => paraSegmento(segmento))

      return [...new Set(novos)]
    },

    /**
     * Separa o lote em "aceitas", "ajustadas" e "descartadas".
     *
     * Percorre na ordem da planilha para que o numero da linha no aviso seja o
     * mesmo que a pessoa ve no Excel (+2: o indice comeca em 0 e a primeira
     * linha e o cabecalho).
     *
     * Descarta so dois casos, porque nos dois nao existe registro possivel:
     * linha sem codigo do cliente (e a chave do cliente no banco) e codigo
     * repetido (a segunda ocorrencia inflaria o faturamento no dashboard).
     * Todo o resto e enviado, com os campos problematicos vazios.
     */
    analiseDoLote: (state) => {
      const aceitas = []
      const ajustadas = []
      const descartadas = []
      const vistos = new Map()

      state.dadosTratados.forEach((linha, indice) => {
        const dto = paraClienteDTO(linha)
        const numeroLinha = indice + 2

        // Linha totalmente vazia (acontece no fim de planilha editada a mao):
        // ignora em silencio, nao e erro que a pessoa precise ver.
        const temAlgumDado = Object.values(dto).some((v) => v !== '' && v !== null)
        if (!temAlgumDado) return

        if (!dto.codigoCliente) {
          descartadas.push({
            linha: numeroLinha,
            codigo: '',
            motivo: 'sem código do cliente — é o campo que identifica o registro'
          })
          return
        }

        const anterior = vistos.get(dto.codigoCliente)

        if (anterior) {
          descartadas.push({
            linha: numeroLinha,
            codigo: dto.codigoCliente,
            motivo: `código repetido (já aparece na linha ${anterior})`
          })
          return
        }

        vistos.set(dto.codigoCliente, numeroLinha)

        // nome e obrigatorio no banco (coluna not null): sem ele, o codigo faz
        // as vezes de nome. Nao inventamos informacao, so reusamos a chave.
        if (!dto.nomeCliente) dto.nomeCliente = dto.codigoCliente

        // Faturamento negativo nao e aproveitavel numa analise de retorno.
        if (dto.faturamentoAnual !== null && dto.faturamentoAnual < 0) {
          dto.faturamentoAnual = null
        }

        const avisos = ajustesDaLinha(dto, linha)

        if (avisos.length) {
          ajustadas.push({ linha: numeroLinha, codigo: dto.codigoCliente, avisos })
        }

        aceitas.push(dto)
      })

      return { aceitas, ajustadas, descartadas }
    },

    totalAceitas() {
      return this.analiseDoLote.aceitas.length
    },

    ajustadas() {
      return this.analiseDoLote.ajustadas
    },

    descartadas() {
      return this.analiseDoLote.descartadas
    },

    // Sem nenhuma linha aproveitavel nao vale a viagem ate o servidor.
    podeEnviar() {
      return this.totalAceitas > 0 && !this.enviando
    }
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
      // Tratamento de apresentação: deixa a prévia legível na tela e põe as
      // colunas no nome oficial, para o resto do store achar os campos.
      // A padronização que vale é a do backend e a do Python - este store não
      // tem a última palavra sobre o dado que vai para o banco.
      this.dadosTratados = this.dadosOriginais.map((linha) => {
        const novaLinha = renomearColunas(linha)

        for (const [chave, valor] of Object.entries(novaLinha)) {
          if (typeof valor === 'string') {
            novaLinha[chave] = valor.trim().replace(/\s{2,}/g, ' ')
          }
        }

        if (novaLinha.segmento !== undefined) {
          novaLinha.segmento = paraSegmento(novaLinha.segmento)
        }

        if (novaLinha.nivel_cliente !== undefined) {
          // Só maiúsculas, e nada além disso: a prévia mostra o nível COMO ESTÁ
          // na planilha. Marcar aqui o nível que não deu ("D (?)", por exemplo)
          // sujaria o dado - o texto da marca voltaria depois na mensagem de
          // ajuste, que leria 'nível "D (?)" não é A, B ou C'. Quem avisa é a
          // lista de linhas ajustadas, e o valor segue intacto para conferência.
          novaLinha.nivel_cliente = texto(novaLinha.nivel_cliente).toUpperCase()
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

      const { aceitas } = this.analiseDoLote

      if (!aceitas.length) {
        // Chegar aqui significa que nenhuma linha tem codigo do cliente. Quase
        // sempre e o cabecalho que nao casou, nao a planilha que esta vazia.
        this.erroEnvio = this.colunasAusentes.includes('codigo_cliente')
          ? 'Não encontrei a coluna com o código do cliente. Confira o nome do cabeçalho na planilha.'
          : 'Nenhuma linha tem código do cliente, que é o campo usado para identificar o registro.'
        return false
      }

      this.enviando = true

      try {
        const { data } = await api.post('/api/upload', {
          arquivo: this.arquivo?.name || 'planilha.xlsx',
          // recebidas = quantas linhas a planilha tinha, antes de qualquer
          // descarte. O backend usa isso para calcular o que foi rejeitado.
          recebidas: this.dadosOriginais.length,
          clientes: aceitas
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
