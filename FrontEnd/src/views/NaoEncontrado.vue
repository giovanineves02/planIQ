<script setup>
import { useRouter } from 'vue-router'
import logo from '../assets/logo.png'

const router = useRouter()
</script>

<template>
  <div class="flex min-h-screen w-full flex-col items-center justify-center bg-[#030D24] px-6 text-center">
    <!-- Glow de fundo, no mesmo tom das outras telas -->
    <div class="pointer-events-none absolute left-1/2 top-[-120px] size-[520px] -translate-x-1/2 rounded-full bg-[#2563EB] opacity-25 blur-[90px]" />

    <div class="relative z-10 flex flex-col items-center">
      <img :src="logo" alt="Logo PlanIQ" class="h-14 w-14 rounded-md object-cover" />

      <p class="mt-8 font-mono text-5xl font-bold text-[#22D3EE]">404</p>

      <h1 class="mt-4 text-2xl font-bold text-[#E8F0FE]">Página não encontrada</h1>

      <p class="mt-3 max-w-md text-sm leading-6 text-[#6E8DCE]">
        O endereço digitado não existe no PlanIQ. Verifique o link ou volte para o início.
      </p>

      <div class="mt-9 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          class="cursor-pointer rounded-[10px] bg-[#2563EB] px-6 py-3 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#22D3EE] hover:text-[#030D24]"
          @click="router.push('/')"
        >
          Voltar ao início
        </button>

        <button
          type="button"
          class="cursor-pointer rounded-[10px] border border-[#2250A5] px-6 py-3 text-sm font-semibold text-[#93B8FF] transition-colors duration-200 hover:border-[#22D3EE] hover:text-white"
          @click="router.push('/dashboard')"
        >
          Ir para o painel
        </button>
      </div>
    </div>
  </div>
</template>
