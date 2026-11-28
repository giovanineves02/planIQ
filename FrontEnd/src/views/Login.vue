<script setup>
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useAuthStore } from "../store/authStore";
import logo from "../assets/logo.png";

const router = useRouter();
const rota = useRoute();
const auth = useAuthStore();

const email = ref("");
const senha = ref("");

// Quando o token expira, o interceptador do api.js devolve para ca com
// ?expirou=1. Sem este aviso a pessoa seria deslogada sem entender por que.
const expirou = ref(rota.query.expirou === "1");

async function handleSubmit() {
  expirou.value = false;

  const entrou = await auth.entrar(email.value, senha.value);

  if (entrou) {
    // A guarda de rota guarda em ?destino a tela que a pessoa tentou abrir
    // antes de ser mandada para o login. Conferimos o tipo porque uma query
    // repetida (?destino=a&destino=b) chega como lista e quebraria o push.
    const destino = rota.query.destino;
    router.push(typeof destino === "string" ? destino : "/dashboard");
  }
}

function voltarParaLanding() {
  router.push("/");
}
</script>

<template>
  <div class="bg-[#030d24] min-h-screen w-full relative overflow-hidden flex flex-col">
    <!-- Glow orbs -->
    <div class="absolute bg-[#2563eb] blur-[90px] left-[-112px] opacity-35 rounded-full size-[600px] top-[-70px] pointer-events-none" />
    <div class="absolute bg-[#0a1f5c] blur-[90px] left-[500px] opacity-35 rounded-full size-[500px] top-[288px] pointer-events-none" />
    <div class="absolute bg-[#22d3ee] blur-[90px] left-[413px] opacity-10 rounded-full size-[300px] top-[4px] pointer-events-none" />

    <!-- Navbar -->
    <div class="relative z-10 flex h-[64px] items-center justify-between max-w-[1152px] w-full mx-auto px-[24px]">
      <!-- Logo -->
      <div class="flex gap-[12px] items-center">
        <img :src="logo" alt="Logo PlanIQ" class="h-10 w-10 rounded-md object-cover" />
        <p class="font-bold text-white whitespace-nowrap">
          <span>Plan</span><span class="text-[#22d3ee]">IQ</span>
        </p>
      </div>

      <!-- Back button -->
      <button
        @click="voltarParaLanding"
        class="cursor-pointer bg-transparent border-none font-semibold text-[#93b8ff] hover:text-white transition-colors"
      >
        ← Voltar ao início
      </button>
    </div>

    <!-- Login card -->
    <div class="relative z-10 flex flex-1 items-center justify-center px-6 py-16">
      <form
        @submit.prevent="handleSubmit"
        class="bg-[rgba(7,25,61,0.9)] border border-[rgba(37,99,235,0.3)] rounded-[20px] p-[48px] w-full max-w-[576px] flex flex-col items-start"
      >
        <!-- Logo -->
        <div class="flex items-start justify-center w-full">
          <img :src="logo" alt="Logo PlanIQ" class="h-14 w-14 rounded-md object-cover" />
        </div>

        <!-- Heading -->
        <div class="flex flex-col h-[66px] items-center pt-[24px] w-full">
          <p class="font-bold leading-[42px] text-[#e8f0fe] text-[28px] text-center whitespace-nowrap w-full">
            Acesse o PlanIQ
          </p>
        </div>

        <!-- Subtitle -->
        <div class="flex flex-col items-center pt-[8px] w-full">
          <p
            class="font-normal leading-[23.04px] text-[#5b80b8] text-sm text-center w-full"
          >
            Entre com suas credenciais para acessar o painel de gestão de planilhas e dashboards.
          </p>
        </div>

        <!-- Inputs -->
        <div class="flex flex-col gap-[14px] pt-[32px] pb-[24px] w-full">
          <input
            type="email"
            v-model="email"
            required
            autocomplete="email"
            placeholder="seu@email.com"
            class="bg-[rgba(2,8,24,0.7)] border border-[rgba(37,99,235,0.3)] rounded-[10px] h-[51.609px] px-[18px] w-full font-normal text-sm text-[#e8f0fe] placeholder:text-[rgba(232,240,254,0.5)] outline-none focus:border-[rgba(37,99,235,0.7)] transition-colors"
          />
          <input
            type="password"
            v-model="senha"
            required
            autocomplete="current-password"
            placeholder="Senha"
            class="bg-[rgba(2,8,24,0.7)] border border-[rgba(37,99,235,0.3)] rounded-[10px] h-[51.609px] px-[18px] w-full font-normal text-sm text-[#e8f0fe] placeholder:text-[rgba(232,240,254,0.5)] outline-none focus:border-[rgba(37,99,235,0.7)] transition-colors"
          />

          <!-- Sessão expirada: aviso de por que a pessoa voltou para o login -->
          <p
            v-if="expirou"
            class="rounded-[10px] border border-[rgba(34,211,238,0.3)] bg-[rgba(34,211,238,0.08)] px-4 py-3 text-xs text-[#22d3ee]"
          >
            Sua sessão expirou. Entre novamente para continuar.
          </p>

          <!-- Erro do backend: credenciais inválidas, servidor fora do ar... -->
          <p
            v-if="auth.erro"
            class="rounded-[10px] border border-red-400/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
          >
            {{ auth.erro }}
          </p>
        </div>

        <!-- Submit button -->
        <button
          type="submit"
          :disabled="auth.carregando"
          class="h-[52.781px] w-full cursor-pointer rounded-[10px] bg-[#2563EB] text-center text-base font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#22D3EE] hover:text-[#030D24] hover:shadow-[0_0_24px_rgba(34,211,238,0.7)] active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 disabled:hover:bg-[#2563EB] disabled:hover:text-white disabled:hover:shadow-none"
        >
          {{ auth.carregando ? "Entrando..." : "Entrar no sistema" }}
        </button>

        <!-- Forgot password -->
        <div class="flex flex-col h-[40px] items-center pt-[20px] w-full">
          <p
            class="font-normal text-[#5b80b8] text-xs text-center whitespace-nowrap"
          >
            Esqueceu a senha?
            <button
              type="button"
              class="text-[#22d3ee] bg-transparent border-none cursor-pointer hover:underline text-xs"
            >
              Recuperar acesso
            </button>
          </p>
        </div>
      </form>
    </div>

    <!-- Footer -->
    <div class="relative z-10 border-t border-[rgba(37,99,235,0.15)] flex flex-col items-center px-[24px] py-[32px] w-full">
      <div class="flex gap-[10px] items-center justify-center w-full">
        <img :src="logo" alt="Logo PlanIQ" class="h-6 w-6 rounded-md object-cover" />
        <p class="font-bold text-center text-white whitespace-nowrap">
          <span>Plan</span><span class="text-[#22d3ee]">IQ</span>
        </p>
      </div>
      <p
        class="font-normal leading-[18.72px] text-xs text-[#5b80b8] text-center whitespace-nowrap pt-[12px]"
      >
        Projeto Integrador · SENAI Robert Mange · 2026
      </p>
    </div>
  </div>
</template>