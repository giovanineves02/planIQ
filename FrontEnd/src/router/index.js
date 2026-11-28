import { createRouter, createWebHistory } from 'vue-router'
import { CHAVE_TOKEN } from '../services/api'
import Home from '../views/Landing.vue'
import Login from '../views/Login.vue'
import Upload from '../views/Upload.vue'
import Dashboard from '../views/DashboardView.vue'
import Relatorios from '../views/RelatoriosView.vue'
import NaoEncontrado from '../views/NaoEncontrado.vue'

// meta.publica = true: abre sem estar logado. O resto exige token.
const routes = [
  {
    path: '/',
    name: 'Home',
    component: Home,
    meta: { publica: true }
  },
  {
    path: '/login',
    name: 'Login',
    component: Login,
    meta: { publica: true }
  },
  {
    path: '/dashboard',
    name: 'Dashboard',
    component: Dashboard
  },
  {
    path: '/upload',
    name: 'Upload',
    component: Upload
  },
  {
    path: '/relatorios',
    name: 'Relatorios',
    component: Relatorios
  },
  {
    // Precisa ser a ULTIMA: casa com qualquer caminho que nao bateu acima.
    path: '/:caminho(.*)*',
    name: 'NaoEncontrado',
    component: NaoEncontrado,
    meta: { publica: true }
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

router.beforeEach((para) => {
  // Lemos o localStorage, nao o authStore: esta funcao roda fora de um
  // componente e o localStorage e a fonte da verdade que sobrevive ao F5.
  const autenticado = Boolean(localStorage.getItem(CHAVE_TOKEN))

  // Tela interna sem token: vai para o login guardando o destino, para
  // voltar para ca depois de entrar.
  if (!para.meta.publica && !autenticado) {
    return { name: 'Login', query: { destino: para.fullPath } }
  }

  // Ja logado tentando abrir o login de novo: manda para o painel.
  if (para.name === 'Login' && autenticado) {
    return { name: 'Dashboard' }
  }

  return true
})

export default router
