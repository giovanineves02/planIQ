# PlanIQ · Front-end

Interface web do PlanIQ em **Vue 3**. É por aqui que o usuário entra no sistema, envia a planilha
de clientes, confere a prévia dos dados tratados e acompanha os indicadores da carteira nos
dashboards.

| | Endereço |
|---|---|
| Produção (Vercel) | *pendente — ver [Deploy no README geral](../README.md#deploy)* |
| Desenvolvimento | <http://localhost:5173> |

[← Voltar ao README geral](../README.md)

---

## Sumário

1. [Stack](#stack)
2. [O que esta camada faz](#o-que-esta-camada-faz)
3. [Por que validar no navegador](#por-que-validar-no-navegador)
4. [Arquitetura](#arquitetura)
5. [Estrutura de `src/`](#estrutura-de-src)
6. [Mapa de arquivos por domínio](#mapa-de-arquivos-por-domínio)
7. [Telas](#telas)
8. [Pinia: as stores](#pinia-as-stores)
9. [Axios: o cliente HTTP](#axios-o-cliente-http)
10. [Vue Router](#vue-router)
11. [Identidade visual](#identidade-visual)
12. [Princípios de código](#princípios-de-código)
13. [Configuração, execução e build](#configuração-execução-e-build)

---

## Stack

| Pacote | Versão | Uso no projeto | Documentação |
|---|---|---|---|
| Vue 3 | 3.5 | Framework da interface, Composition API com `<script setup>` | <https://vuejs.org> |
| Vite | 8 | Servidor de desenvolvimento e build de produção | <https://vite.dev> |
| Vue Router | 4 | Navegação e guarda de rota | <https://router.vuejs.org> |
| Pinia | 4 | Estado global: sessão, upload e dados do painel | <https://pinia.vuejs.org> |
| Axios | 1.7 | Cliente HTTP, com interceptadores de token e de 401 | <https://axios-http.com> |
| SheetJS (`xlsx`) | 0.18 | Leitura de `.xlsx`, `.xls` e `.csv` no navegador | <https://sheetjs.com> |
| Tailwind CSS | 4 | Estilização por classes utilitárias | <https://tailwindcss.com> |

Tailwind entra pelo plugin oficial do Vite (`@tailwindcss/vite`), sem `tailwind.config.js` nem
PostCSS: a configuração fica em `src/style.css`.

> **Sem biblioteca de gráficos.** Os gráficos do dashboard são desenhados à mão, com **SVG** (o
> anel de distribuição por nível) e **barras em CSS** com largura proporcional. A decisão evita
> uma dependência a mais para cinco visualizações simples, e deixa cada barra sob controle direto
> do template.

## O que esta camada faz

| Função | Onde acontece |
|---|---|
| **Login e sessão** | `Login.vue` + `authStore.js`. Guarda o token JWT e os dados do usuário |
| **Leitura da planilha** | `Upload.vue` + `uploadStore.js`. O arquivo é lido **dentro do navegador** com o `xlsx`; nada sobe nesta etapa |
| **Tratamento e prévia** | `uploadStore.tratarDados()` — espaços, segmento padronizado, nível em maiúsculas — e a tabela de pré-visualização |
| **Aviso antecipado de segmento inválido** | Getter `segmentosDesconhecidos`: mostra na tela o que o back-end vai recusar, antes da viagem ao servidor |
| **Envio do lote** | `POST /api/upload` com as linhas convertidas para `ClienteDTO` |
| **Dashboard** | `DashboardView.vue` + `painelStore.js`: indicadores, insights, contratações por mês, distribuição por nível, retorno por segmento, maiores clientes, serviços, boxplot, intervalo de confiança, correlação e qualidade da importação |
| **Relatórios** | `RelatoriosView.vue`: histórico de planilhas processadas e a carteira de clientes gravada no banco |

**Esta camada não acessa o banco de dados.** Todo dado chega por HTTP, pela API Spring Boot. O
navegador não conhece host, usuário nem senha do PostgreSQL — e não deveria: tudo que entra num
bundle JavaScript é público, inclusive as variáveis `VITE_`.

## Por que validar no navegador

O tratamento que acontece aqui existe por **usabilidade**, não por segurança. É o próprio código
que diz isso, em `uploadStore.tratarDados()`:

```js
// Tratamento de apresentação: deixa a prévia legível na tela.
// A padronização que vale é a do backend e a do Python - este store não
// tem a última palavra sobre o dado que vai para o banco.
```

O ganho é concreto:

- **resposta imediata** — a pessoa vê as linhas lidas e já padronizadas sem esperar o servidor;
- **erro evitado antes do envio** — `segmentosDesconhecidos` aponta `'Agro'` na tela; sem esse
  aviso, o back-end devolveria 400 e **nenhuma linha** entraria, depois da viagem toda;
- **conversão para o formato que a API aceita** — data em ISO e faturamento numérico, feitos aqui
  para o `LocalDate` e o `Double` do Java não recusarem o corpo;
- **menos tráfego** — o arquivo em si nunca é enviado, apenas as linhas em JSON.

Mas isso **não substitui a validação do servidor**, por um motivo simples: *a tela não é a única
porta de entrada da API*. Quem tiver um token chama `POST /api/upload` pelo Thunder Client, pelo
Postman ou por um script. E o JavaScript que roda no navegador é totalmente editável por quem o
executa — desabilitar uma checagem no front é trivial.

Por isso as mesmas regras existem em três camadas, de propósito:

```mermaid
flowchart LR
    A["Navegador<br/>uploadStore.js"] -->|"linhas em ClienteDTO"| B["Spring Boot<br/>ClienteDTO + ClienteValidacaoService"]
    B -->|"linhas aprovadas"| C["Python<br/>limpeza.py"]
    A -.->|"usabilidade"| A
    B -.->|"autoridade: never trust the client"| B
    C -.->|"proteção do banco"| C
```

A camada do meio é a que **decide**. A primeira melhora a experiência; a terceira protege o banco
contra o que tenha escapado.

> **Atenção à manutenção:** a tabela de segmentos aparece em `src/store/uploadStore.js`
> (`SEGMENTOS`), em `ClienteValidacaoService.java` (`SEGMENTOS`) e em
> `analytics-python/limpeza.py` (`SEGMENTOS`). Mudou em um, mude nos três — senão uma linha passa
> por uma camada e é recusada na seguinte. Os três arquivos trazem esse aviso em comentário.

## Arquitetura

As telas nunca chamam `axios` diretamente. Toda requisição desce por uma store, e toda store usa a
mesma instância configurada em `services/api.js`.

```mermaid
flowchart LR
    V["View<br/>src/views/"] --> S["Store<br/>src/store/"]
    S --> SV["api.js<br/>instância do Axios"]
    SV -->|"Authorization: Bearer token"| BE["API Spring Boot"]
    R["Vue Router<br/>src/router/index.js"] -.->|"lê o token no localStorage"| LS[("localStorage")]
    S -.-> LS
    C["Components<br/>Header · Sidebar · CardIndicador"] --> V
    F["formato.js<br/>moeda · número · data"] --> V
```

Nenhuma view importa `axios`; nenhuma store conhece HTTP além da rota que chama. O tratamento de
token expirado acontece em um lugar só — o interceptador de resposta.

## Estrutura de `src/`

```
src/
├── main.js                   # cria o app e registra Pinia e Router
├── App.vue                   # só o <RouterView /> dentro da moldura de altura total
├── style.css                 # import do Tailwind e estilos base do tema escuro
├── router/
│   └── index.js              # 6 rotas + guarda de navegação
├── store/
│   ├── authStore.js          # sessão: token, usuário, entrar e sair
│   ├── uploadStore.js        # leitura da planilha, tratamento e envio
│   └── painelStore.js        # dados do Dashboard e dos Relatórios
├── services/
│   ├── api.js                # instância do Axios, interceptadores e mensagemDoErro()
│   └── formato.js            # moeda, número, porcentagem e data em pt-BR
├── views/
│   ├── Landing.vue           # apresentação pública
│   ├── Login.vue             # formulário de acesso
│   ├── Upload.vue            # envio da planilha e prévia
│   ├── DashboardView.vue     # indicadores, insights e visualizações
│   ├── RelatoriosView.vue    # histórico de lotes e carteira de clientes
│   └── NaoEncontrado.vue     # rota 404
├── components/
│   ├── Header.vue            # cabeçalho da Landing
│   ├── Sidebar.vue           # menu da área interna + usuário e botão Sair
│   ├── Footer.vue            # rodapé da Landing
│   ├── CardIndicador.vue     # cartão de indicador, com barra de progresso opcional
│   └── BrandMark.vue         # marca; hoje não referenciado
└── assets/logo.png
```

## Mapa de arquivos por domínio

| Domínio | View | Store | Rota da API |
|---|---|---|---|
| **Sessão** | `Login.vue` | `authStore.js` | `POST /api/auth/login` |
| **Planilha** | `Upload.vue` | `uploadStore.js` | `POST /api/upload` |
| **Dashboard** | `DashboardView.vue` | `painelStore.js` | `GET /api/dashboard` |
| **Relatórios** | `RelatoriosView.vue` | `painelStore.js` | `GET /api/upload`, `GET /api/clientes` |
| **Pública** | `Landing.vue`, `NaoEncontrado.vue` | — | — |
| **Navegação** | `Sidebar.vue` | `authStore.js` (nome e logout) | — |
| **Formatação** | todas | — | `services/formato.js` |

## Telas

| Rota | Tela | Acesso | Conteúdo |
|---|---|---|---|
| `/` | `Landing` | Público | Apresentação do PlanIQ, recursos e botão de entrada |
| `/login` | `Login` | Público | E-mail e senha; aviso de sessão expirada quando chega com `?expirou=1` |
| `/upload` | `Upload` | Autenticado | Escolha do arquivo, resumo (linhas e colunas), aviso de segmento desconhecido, botão de envio, cartão do lote com status e prévia da importação |
| `/dashboard` | `DashboardView` | Autenticado | Indicadores, insights estratégicos e as visualizações da carteira |
| `/relatorios` | `RelatoriosView` | Autenticado | Planilhas processadas e a carteira gravada no banco |
| `/:caminho(.*)*` | `NaoEncontrado` | Público | 404 |

### Upload

Formatos aceitos: `.xlsx`, `.xls` e `.csv`. O fluxo tem dois momentos claros — **ler** e
**enviar**:

1. escolher ou arrastar o arquivo dispara `lerArquivo()`, que valida a extensão, lê a primeira aba
   e preenche a prévia;
2. o botão **Enviar** só habilita quando há linha lida e nenhum envio em andamento
   (`podeEnviar`), e chama `enviarParaBackend()`.

Depois do envio, a tela mostra o **cartão do lote**: número, status (`AGUARDANDO_ETL`,
`PROCESSANDO`, `PROCESSADO` ou `ERRO`), a mensagem devolvida pelo back-end e os contadores de
linhas recebidas e válidas.

### Dashboard

Consome `GET /api/dashboard`, cujo corpo é `{ lote, resultado }` — e `resultado` é o JSON gravado
pelo serviço Python.

| Bloco | Dado de origem | Como é desenhado |
|---|---|---|
| Indicadores | `resumo` | `CardIndicador` |
| Insights estratégicos | `insights` | Lista de frases |
| Contratações por mês | `porMes` | Barras em CSS, largura proporcional |
| Distribuição por nível | `porNivel` | Anel em SVG, rotacionado em -90° |
| Retorno por segmento | `porSegmento` | Tabela com barra de participação |
| Maiores clientes | `topClientes` | Tabela |
| Serviços mais contratados | `porServico` | Tabela com percentual |
| Dispersão do faturamento | `boxplot` | Quartis, limites e outliers |
| Intervalo de confiança | `intervaloConfianca` | Faixa de 95% para a média |
| Correlação | `correlacao` | Pearson, Spearman e a interpretação |
| Qualidade da importação | `qualidade` | Linhas recebidas, válidas e correções aplicadas |

Quando ainda não existe lote processado, o back-end devolve `{ lote: null, resultado: null }` — é
o que o getter `semDados` detecta, e a tela mostra *"Nenhuma planilha processada ainda"* com um
atalho para o envio, em vez de uma mensagem de erro.

## Pinia: as stores

Cada store tem três partes: **state** (os dados), **getters** (valores derivados, recalculados
sozinhos quando o state muda) e **actions** (funções que alteram o state e falam com a API).

### `store/authStore.js` — sessão

| Parte | Item | Descrição |
|---|---|---|
| State | `token` | Token JWT; inicializado a partir do `localStorage` |
| | `usuario` | `{ id, nome, email, cargo, perfil, criadoEm }` |
| | `erro`, `carregando` | Mensagem de falha do login e indicador de requisição em andamento |
| Getters | `autenticado` | `true` quando existe token |
| | `primeiroNome` | Usado no rodapé da sidebar |
| | `ehAdmin` | `perfil === 'ADMIN'` |
| Actions | `entrar(email, senha)` | `POST /api/auth/login`; guarda token e usuário e devolve `true` para a tela navegar |
| | `sair()` | Limpa o state e o `localStorage` |

O token fica **também** no `localStorage` (chaves `planiq.token` e `planiq.usuario`): o state do
Pinia é recriado do zero a cada recarga da página, e sem isso um F5 deslogaria o usuário. A
leitura do usuário salvo está protegida por `try/catch` — conteúdo corrompido no `localStorage`
faz começar deslogado, em vez de quebrar a aplicação na primeira linha.

### `store/uploadStore.js` — planilha

| Parte | Item | Descrição |
|---|---|---|
| State | `arquivo` | O `File` escolhido |
| | `dadosOriginais` | Linhas como vieram da planilha |
| | `dadosTratados` | As mesmas linhas com espaços, segmento e nível tratados |
| | `erro`, `erroEnvio`, `enviando` | Falha na leitura, falha no envio e envio em andamento |
| | `lote` | O `LoteDTO` devolvido pelo back-end |
| Getters | `totalLinhas`, `totalColunas`, `colunas` | Resumo da planilha lida |
| | `segmentosDesconhecidos` | Segmentos que o back-end vai recusar |
| | `podeEnviar` | Há linha lida e nenhum envio em andamento |
| Actions | `lerArquivo(file)` | Confere a extensão, lê a primeira aba com o `xlsx` e chama `tratarDados()` |
| | `tratarDados()` | Tratamento de apresentação, sobre uma cópia de cada linha |
| | `enviarParaBackend()` | `POST /api/upload` com as linhas convertidas |
| | `limpar()` | Volta ao estado inicial |

#### As três conversões do envio

`paraClienteDTO()` traduz cada linha de `snake_case` (o cabeçalho da planilha) para o `ClienteDTO`
em camelCase, e resolve três incompatibilidades reais:

| Função | Problema que resolve |
|---|---|
| `paraDataISO` | A data chega em três formatos — número serial do Excel, `"2025-01-15"` e `"15/02/2025"` — e o `LocalDate` do Java só aceita o ISO. O serial é convertido pelo próprio `XLSX.SSF.parse_date_code`, não à mão: montar um `Date` e ler o dia no fuso do navegador devolveria o **dia anterior** no Brasil (UTC-3) |
| `paraNumero` | Planilha brasileira escreve `"1.850.000,00"`; o campo é `Double` com `@Positive` no back-end |
| `texto` | Nunca devolve `undefined`, e remove espaço nas bordas e espaço duplo no meio |

Formato desconhecido de data é enviado **como veio**, de propósito: o back-end recusa com uma
mensagem clara (*"confira números e datas"*), o que é melhor do que inventar uma data aqui.

### `store/painelStore.js` — dashboard e relatórios

Três endpoints em uma store só, porque as duas telas mostram recortes do mesmo lote processado —
separar duplicaria o estado de carregamento.

| Parte | Item | Descrição |
|---|---|---|
| State | `lote`, `resultado` | Resposta de `GET /api/dashboard` |
| | `lotes` | `GET /api/upload` — histórico |
| | `clientes` | `GET /api/clientes` — carteira do último lote |
| | `carregando`, `erro` | Estado da requisição |
| Getters | `semDados` | `true` quando não há `resultado` |
| | `resumo`, `porSegmento`, `porNivel`, `porConsultor`, `porServico`, `porMes`, `topClientes`, `insights`, `qualidade`, `boxplot`, `correlacao`, `intervaloConfianca` | Atalhos para os blocos do JSON do Python, com valor padrão vazio |
| | `totalLinhasValidas`, `totalLinhasRecusadas` | Somatórios do histórico, para os indicadores dos Relatórios |
| Actions | `carregarDashboard()` | `GET /api/dashboard` |
| | `carregarRelatorios()` | `GET /api/upload` e `GET /api/clientes` **em paralelo** com `Promise.all` — são independentes e a tela precisa dos dois |

Os getters devolvem `{}` ou `[]` quando o bloco não existe. Isso mantém o template simples: não é
preciso `v-if` encadeado para cada bloco, e uma estatística nova no Python não quebra a tela.

## Axios: o cliente HTTP

```js
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8080',
  headers: { 'Content-Type': 'application/json' }
})
```

`VITE_API_URL` é a raiz da API, **sem `/` no fim** — as stores escrevem o caminho completo
(`/api/dashboard`).

### Interceptadores

| Interceptador | O que faz |
|---|---|
| **Requisição** | Lê `planiq.token` do `localStorage` e acrescenta `Authorization: Bearer <token>` |
| **Resposta** | Em `401` **fora** das rotas de entrada, limpa a sessão e redireciona para `/login?expirou=1` |

A exceção para `/api/auth/login` e `/api/auth/register` não é detalhe: nessas rotas, `401`
significa *"e-mail ou senha inválidos"*, e essa mensagem precisa chegar à tela. Sem a distinção,
errar a senha recarregaria a própria tela de login e **apagaria o aviso**.

### `mensagemDoErro(erro, padrao)`

O `GlobalExceptionHandler` do back-end sempre devolve a chave `mensagem`, e nos erros de validação
acrescenta `campos` (mapa campo → motivo) ou `erros` (lista com o índice do item reprovado). A
função escolhe a informação **mais específica** disponível:

| Situação | Mensagem exibida |
|---|---|
| `ERR_NETWORK` | *"Não foi possível falar com o servidor. Confira se o backend está ligado."* |
| `erros[]` presente | `Linha 7 da planilha — nivelCliente: O nivel deve ser A, B ou C` |
| `campos{}` presente | `email: E-mail invalido` |
| só `mensagem` | O texto do back-end |

O `+2` no cálculo da linha (`indice + 2`) converte o índice da lista, que começa em 0, no número
da linha no Excel, que tem o cabeçalho na linha 1. Sem isso o usuário procuraria o erro na linha
errada.

## Vue Router

Modo `createWebHistory()` — URLs sem `#`. É por isso que o `vercel.json` existe: sem o *rewrite*
de SPA, abrir `/dashboard` direto no navegador daria 404 na Vercel.

```js
router.beforeEach((para) => {
  const autenticado = Boolean(localStorage.getItem(CHAVE_TOKEN))

  if (!para.meta.publica && !autenticado) {
    return { name: 'Login', query: { destino: para.fullPath } }
  }
  if (para.name === 'Login' && autenticado) {
    return { name: 'Dashboard' }
  }
  return true
})
```

Três decisões aqui:

- **`meta.publica` em vez de `meta.privada`.** O padrão é exigir login; rota nova nasce protegida.
  Esquecer de marcar uma tela pública manda para o login — visível. O contrário seria silencioso.
- **A guarda lê o `localStorage`, não a store.** A função roda fora de um componente, e o
  `localStorage` é a fonte que sobrevive ao F5.
- **`?destino=`** guarda a tela que a pessoa tentou abrir, para voltar a ela depois do login. O
  `Login.vue` confere se o valor é string: uma query repetida (`?destino=a&destino=b`) chega como
  lista e quebraria o `push`.

A rota catch-all precisa ser a **última** do array, senão engole todas as de cima.

**A guarda controla a navegação, não a segurança.** Quem editar o `localStorage` consegue abrir
`/dashboard`; o que não consegue é obter dado nenhum, porque o `SecurityFilter` do back-end exige
um JWT válido e responde 401 sem ele — e o interceptador de resposta devolve a pessoa ao login.

## Identidade visual

Tema escuro, com as cores declaradas como hex literais nas classes do Tailwind:

| Cor | Uso |
|---|---|
| `#030D24` | Fundo da aplicação |
| `#071332` · `#081333` | Fundo dos cartões e tabelas |
| `#2563EB` · `#4D84F5` | Azul de ação: botões e links |
| `#22D3EE` | Ciano de destaque: números e ênfase |
| `#1A3972` | Bordas |
| `#6E8DCE` · `#5B80B8` | Texto secundário |

A `Sidebar` é o menu da área interna, incluída diretamente por `Upload.vue`, `DashboardView.vue` e
`RelatoriosView.vue` — o `App.vue` traz apenas o `<RouterView />`, então as telas públicas
(`Landing` e `Login`) ficam livres dela e usam `Header` e `Footer` no lugar. A sidebar tem três
itens ativos (**Dashboard**, **Importar Planilha**, **Relatórios & Insights**), itens futuros
exibidos como botões desabilitados com o rótulo *"em breve"*, e no rodapé o nome de quem está
logado com o botão **Sair**.

Toda tabela larga fica dentro de um contêiner com `overflow-x-auto`, para rolar sozinha sem
empurrar a página para o lado.

## Princípios de código

| Princípio | Como aparece aqui |
|---|---|
| **Separação de responsabilidades** | View renderiza, store guarda estado e regras, `api.js` conhece o transporte. Nenhuma view importa `axios` |
| **Componentização** | `CardIndicador` é o mesmo cartão em Dashboard e Relatórios; `Sidebar` e `Footer` existem uma vez |
| **Estado centralizado** | Sessão, planilha e dados do painel vivem no Pinia, não em `props` passadas de tela em tela |
| **Fonte única de verdade** | `CHAVE_TOKEN` e `CHAVE_USUARIO` são exportadas de `api.js` e importadas pelo router e pela store — nada de string repetida |
| **Imutabilidade do dado bruto** | `tratarDados()` monta uma linha nova; `dadosOriginais` nunca é sobrescrito |
| **Formatação em um lugar** | `formato.js` concentra moeda, número, porcentagem e data, para as duas telas exibirem igual |
| **Nomes em português** | `lerArquivo`, `dadosTratados`, `mensagemDoErro`, `podeEnviar` — igual ao resto do projeto |
| **Comentário que explica o porquê** | Os comentários registram a decisão (por que o `localStorage`, por que o `+2`, por que a exceção no 401), não o óbvio |

## Configuração, execução e build

### Configuração

```bash
cd FrontEnd
copy .env.example .env     # Linux/macOS: cp .env.example .env
```

```
VITE_API_URL=http://localhost:8080
```

Variáveis `VITE_` são lidas **no momento do build** e embutidas no JavaScript publicado. Duas
consequências: ao alterar o endereço, reinicie o `npm run dev` ou gere o build novamente; e nunca
coloque segredo aqui — o valor fica visível para qualquer pessoa que abrir o site.

### Execução

```bash
npm install
npm run dev        # http://localhost:5173
```

O back-end precisa estar no ar para login, envio e dashboard. Para o upload funcionar de ponta a
ponta, o serviço Python também — ele está no caminho crítico.

### Build

```bash
npm run build      # gera dist/
npm run preview    # confere o build localmente
```

Na Vercel: **Root Directory = `FrontEnd`**, *build command* `npm run build`, *output* `dist`, e a
variável `VITE_API_URL` com a URL pública da API. Depois do deploy, cadastre a URL resultante em
`CORS_ORIGINS` no serviço do back-end — **sem `/` no fim** —, senão o navegador bloqueia todas as
chamadas por CORS.
