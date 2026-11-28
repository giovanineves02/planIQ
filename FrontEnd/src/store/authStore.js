// Sessao do usuario: token JWT, dados de quem entrou e as acoes de entrar/sair.
//
// O token fica tambem no localStorage para a sessao sobreviver a um F5 - o
// state do Pinia e recriado do zero a cada recarga da pagina.

import { defineStore } from 'pinia'
import api, { CHAVE_TOKEN, CHAVE_USUARIO, mensagemDoErro } from '../services/api'

// Se o conteudo salvo estiver corrompido, melhor comecar deslogado do que
// quebrar a aplicacao na primeira linha.
function usuarioSalvo() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_USUARIO)) || null
  } catch {
    return null
  }
}

export const useAuthStore = defineStore('auth', {
  state: () => ({
    token: localStorage.getItem(CHAVE_TOKEN) || '',
    usuario: usuarioSalvo(),
    erro: '',
    carregando: false
  }),

  getters: {
    autenticado: (state) => Boolean(state.token),

    // Usado no cabecalho da area interna ("Ola, Nicolas").
    primeiroNome: (state) => (state.usuario?.nome || '').split(' ')[0],

    ehAdmin: (state) => state.usuario?.perfil === 'ADMIN'
  },

  actions: {
    /** POST /api/auth/login. Devolve true quando entrou, para a tela navegar. */
    async entrar(email, senha) {
      this.erro = ''
      this.carregando = true

      try {
        const { data } = await api.post('/api/auth/login', { email, senha })

        // O backend devolve { token, tipo, expiraEmMinutos, usuario }.
        this.token = data.token
        this.usuario = data.usuario

        localStorage.setItem(CHAVE_TOKEN, data.token)
        localStorage.setItem(CHAVE_USUARIO, JSON.stringify(data.usuario))

        return true
      } catch (erro) {
        this.erro = mensagemDoErro(erro, 'Nao foi possivel entrar.')
        return false
      } finally {
        this.carregando = false
      }
    },

    sair() {
      this.token = ''
      this.usuario = null
      this.erro = ''

      localStorage.removeItem(CHAVE_TOKEN)
      localStorage.removeItem(CHAVE_USUARIO)
    }
  }
})
