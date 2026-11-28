// Cliente HTTP unico do projeto: toda chamada ao Spring Boot passa por aqui.
//
// Dois interceptadores fazem o trabalho repetitivo:
//   - no pedido: anexa o token JWT, para nao ter de lembrar disso em cada tela;
//   - na resposta: se o token morreu, limpa a sessao e devolve ao login.

import axios from 'axios'

// Em desenvolvimento o Vite serve em 5173 e o Spring em 8080 - origens
// diferentes. VITE_API_URL diz onde esta a API; sem ela, assume o localhost.
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8080',
  headers: { 'Content-Type': 'application/json' }
})

// Chaves do localStorage. Exportadas porque o router tambem precisa saber se
// existe token, e ler a mesma constante evita erro de digitacao.
export const CHAVE_TOKEN = 'planiq.token'
export const CHAVE_USUARIO = 'planiq.usuario'

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(CHAVE_TOKEN)

  if (token) {
    // O backend espera "Bearer <token>" (ver SecurityFilter).
    config.headers.Authorization = `Bearer ${token}`
  }

  return config
})

// No login, 401 significa "e-mail ou senha invalidos" - e essa mensagem precisa
// chegar na tela. Nas outras rotas, 401 significa "token ausente ou expirado",
// e aí sim a sessao tem de ser limpa. Sem esta distincao, errar a senha
// recarregaria a propria tela de login e apagaria o aviso.
const ROTAS_DE_ENTRADA = ['/api/auth/login', '/api/auth/register']

api.interceptors.response.use(
  (resposta) => resposta,
  (erro) => {
    const url = erro.config?.url || ''
    const ehEntrada = ROTAS_DE_ENTRADA.some((rota) => url.includes(rota))

    if (erro.response?.status === 401 && !ehEntrada) {
      localStorage.removeItem(CHAVE_TOKEN)
      localStorage.removeItem(CHAVE_USUARIO)

      if (window.location.pathname !== '/login') {
        window.location.assign('/login?expirou=1')
      }
    }

    return Promise.reject(erro)
  }
)

/**
 * Acha a mensagem util dentro do erro do Axios.
 *
 * O GlobalExceptionHandler do backend sempre devolve a chave "mensagem", e nos
 * erros de validacao acrescenta "campos" (um objeto campo -> motivo) ou "erros"
 * (uma lista com o indice do item que reprovou). Esta funcao escolhe a mais
 * especifica disponivel, para a tela nao mostrar "Dados invalidos" quando o
 * backend explicou exatamente qual linha da planilha esta errada.
 */
export function mensagemDoErro(erro, padrao = 'Nao foi possivel concluir a operacao.') {
  // Servidor desligado, sem internet ou CORS bloqueado: nao existe resposta.
  if (erro.code === 'ERR_NETWORK') {
    return 'Nao foi possivel falar com o servidor. Confira se o backend esta ligado.'
  }

  const corpo = erro.response?.data

  if (!corpo) return padrao

  // Validacao de lista (POST /api/upload): aponta a linha da planilha.
  if (Array.isArray(corpo.erros) && corpo.erros.length) {
    const primeiro = corpo.erros[0]
    // +2 porque o indice comeca em 0 e a planilha tem uma linha de cabecalho.
    const linha = Number(primeiro.indice) + 2
    return `Linha ${linha} da planilha — ${primeiro.campo}: ${primeiro.erro}`
  }

  // Validacao de objeto (@Valid): "campos" e um mapa campo -> motivo.
  if (corpo.campos) {
    const [campo, motivo] = Object.entries(corpo.campos)[0] || []
    if (campo) return `${campo}: ${motivo}`
  }

  return corpo.mensagem || padrao
}

export default api
