# PlanIQ

Aplicação web para **importação, validação e análise das planilhas comerciais** da *Cti
Comunicação de Dados e Tecnologia LTDA*. O usuário envia a planilha de clientes, o sistema trata e
padroniza os dados, calcula os indicadores da carteira e devolve dashboards com insights
estratégicos.

Projeto Integrador **em grupo** do 2º semestre de Análise e Desenvolvimento de Sistemas — SENAI
Roberto Mange. Integra Frameworks Front-end, Desenvolvimento Back-end e Ciência de Dados.

| Serviço | Endereço de produção |
|---|---|
| Aplicação (front-end, Vercel) | *pendente — ver [Deploy](#deploy)* |
| API (back-end Java, Render) | <https://planiq-api.onrender.com/api/health> |
| Serviço de dados (Python, Render) | <https://planiq-etl.onrender.com/saude> |

---

## Sumário

1. [O problema](#o-problema)
2. [As três camadas](#as-três-camadas)
3. [Arquitetura](#arquitetura)
4. [Banco de dados](#banco-de-dados)
5. [Estrutura do repositório](#estrutura-do-repositório)
6. [Como executar localmente](#como-executar-localmente)
7. [Variáveis de ambiente](#variáveis-de-ambiente)
8. [Endpoints](#endpoints)
9. [Deploy](#deploy)
10. [Documentação por camada](#documentação-por-camada)
11. [Equipe](#equipe)

---

## O problema

A base de clientes é mantida em planilhas Excel preenchidas à mão, o que produz três problemas:

- **erros de digitação** — campo obrigatório vazio, nível fora de A/B/C, faturamento com texto;
- **inconsistências de grafia** — `IND.`, `industria` e `Indústria` são o mesmo segmento, mas
  qualquer contagem os trata como três;
- **nenhuma análise automática** — a pergunta *"qual segmento traz mais retorno?"* não tem
  resposta rápida.

O PlanIQ resolve os três: valida a planilha antes de gravar, unifica as grafias no caminho e
calcula os indicadores sozinho a cada envio.

## As três camadas

| Pasta | Camada | O que faz |
|---|---|---|
| **`FrontEnd/`** | Front-end — Vue 3 + Vite | Telas, leitura do `.xlsx`/`.csv` no navegador, prévia dos dados tratados, dashboards e relatórios. Não fala com o banco |
| **`BackEnd/`** | Back-end — Java 17 + Spring Boot | Autenticação JWT, autorização por perfil, validação no servidor, criação do lote e chamada ao ETL. CRUDs do domínio |
| **`analytics-python/`** | Ciência de dados — Python + FastAPI | ETL: limpa e padroniza, calcula as estatísticas, escreve as frases de análise e **grava os dados analíticos** no PostgreSQL |

Três processos em desenvolvimento (portas 5173, 8080 e 8000) e três serviços em produção,
compartilhando um único banco PostgreSQL.

### O serviço Python não é opcional

`UploadService` chama o ETL **de forma síncrona** e trata a falha como erro do upload. Sem um
Python acessível, o `EtlClient` lança `ResourceAccessException`, o lote vai para `ERRO` e o
usuário recebe *"Não foi possível falar com o serviço de análise (Python)"*. O
`DashboardController`, por sua vez, lê campos que só o Python grava.

Ou seja: **sem o serviço Python, o upload falha e o dashboard volta vazio** — as duas funções
centrais do sistema.

## Arquitetura

```mermaid
flowchart TD
    usuario(("Usuário"))

    subgraph front["Front-end · Vue 3 · porta 5173"]
        views["Views<br/>src/views/"]
        stores["Pinia<br/>src/store/"]
        api_js["Axios<br/>src/services/api.js"]
    end

    subgraph back["Back-end · Spring Boot · porta 8080"]
        ctrl["Controllers<br/>/api/**"]
        seg["Spring Security + JWT<br/>SecurityFilter"]
        srv["Services"]
        etl["EtlClient"]
    end

    subgraph py["Ciência de dados · FastAPI · porta 8000"]
        papi["api.py<br/>POST /etl"]
        pipe["limpeza → analise → insights"]
        pbanco["banco.py"]
    end

    db[("PostgreSQL · Neon")]

    usuario -->|"envia a planilha"| views
    views --> stores
    stores -->|"linhas em ClienteDTO"| api_js
    api_js -->|"Authorization: Bearer token"| ctrl
    ctrl --> seg
    seg --> srv
    srv -->|"cria o lote AGUARDANDO_ETL"| db
    srv --> etl
    etl -->|"POST /etl + X-ETL-Key<br/>loteId, recebidas, linhas"| papi
    papi --> pipe
    pipe --> pbanco
    pbanco -->|"clientes, contratos e estatísticas<br/>fecha o lote"| db
    srv -->|"usuários e CRUDs · JPA"| db
    api_js -->|"GET /api/dashboard"| ctrl
    views -->|"indicadores e gráficos"| usuario
```

### O caminho de um upload, passo a passo

1. **Navegador.** `Upload.vue` recebe o arquivo; a store `uploadStore.js` lê a planilha com a
   biblioteca `xlsx`, faz o tratamento de apresentação (espaços, segmento, nível) e mostra a
   prévia. Nada sai do navegador nesta etapa.
2. **Envio.** `POST /api/upload` com `{ arquivo, recebidas, clientes[] }` — cada cliente no
   formato `ClienteDTO`, em camelCase, com a data já em ISO.
3. **Spring Boot.** `ClienteValidacaoService` revalida o lote inteiro: Bean Validation campo a
   campo, código duplicado, segmento não reconhecido — e padroniza textos. Em seguida grava o
   lote com status `AGUARDANDO_ETL` e **faz o commit**.
4. **Python.** `EtlClient` faz um `POST /etl` síncrono mandando o `loteId`. O serviço reserva o
   lote (`AGUARDANDO_ETL` → `PROCESSANDO`), limpa, calcula, gera as frases e grava clientes,
   contratos e estatísticas em uma única transação, fechando o lote como `PROCESSADO` — ou
   `ERRO`, com o motivo.
5. **Resposta.** O back-end relê o lote e devolve o `LoteDTO` com o status que o Python deixou.
6. **Dashboard.** `GET /api/dashboard` devolve o último lote `PROCESSADO` e o JSON de estatísticas
   calculado pelo Python.

Dois detalhes que explicam o código:

- **`UploadService.enviar` não é `@Transactional`.** Se fosse, o lote do passo 3 só seria gravado
  ao final do método, e o Python — que lê o banco por **outra conexão** — não o encontraria.
- **O lote é criado antes do processamento** justamente para que uma falha fique registrada: o
  Python atualiza aquela linha para `ERRO` com o motivo, e a tela tem o que explicar.

### Quem grava o quê

| Tabela | Gravada por | Lida por |
|---|---|---|
| `usuarios` | Back-end Java (JPA) | Back-end Java |
| `upload_lote` | Back-end cria (`AGUARDANDO_ETL`); **Python** atualiza o status e a mensagem | Back-end Java |
| `cliente`, `consultor`, `servico`, `contrato`, `estatistica_lote` | **Serviço Python** (SQLAlchemy) | Back-end Java → front-end |
| `insights`, `telemetrias` | Back-end Java (CRUD e registro de eventos) | Back-end Java |

O front-end nunca acessa o banco. O Python não devolve os dados calculados ao Java: ele grava e
responde apenas `{"ok": true, "loteId": N}`.

## Banco de dados

**PostgreSQL** — Neon em produção; qualquer PostgreSQL serve em desenvolvimento. O Hibernate roda
com `ddl-auto=update`, então **as tabelas são criadas e atualizadas a partir das entidades
`@Entity`** na primeira subida da API. Não há script DDL a executar à mão.

> O H2 em memória foi **removido** do `pom.xml`. Rodar o back-end exige um PostgreSQL de verdade —
> o próprio Neon serve para desenvolvimento.

```mermaid
erDiagram
    UPLOAD_LOTE ||--o{ CLIENTE : "origina"
    UPLOAD_LOTE ||--o{ ESTATISTICA_LOTE : "gera"
    CONSULTOR ||--o{ CLIENTE : "atende"
    CLIENTE ||--o{ CONTRATO : "possui"
    SERVICO ||--o{ CONTRATO : "compõe"
    CLIENTE ||--o{ INSIGHTS : "recebe"
    CONTRATO ||--o{ INSIGHTS : "recebe"

    USUARIOS {
        bigint id PK
        varchar nome
        varchar email UK
        varchar cargo
        varchar senha "hash BCrypt"
        varchar perfil "USER ou ADMIN"
        timestamp criado_em
    }
    UPLOAD_LOTE {
        bigint id PK
        varchar arquivo
        varchar status "AGUARDANDO_ETL, PROCESSANDO, PROCESSADO ou ERRO"
        varchar mensagem
        int linhas_recebidas
        int linhas_validas
        varchar enviado_por
        timestamp enviado_em
    }
    CLIENTE {
        bigint id PK
        bigint lote_id FK
        varchar codigo_planiq
        varchar nome
        bigint consultor_id FK
        varchar segmento "texto, não FK"
        char nivel "A, B ou C"
        numeric faturamento_anual
        varchar cidade
        char uf
    }
    CONSULTOR {
        bigint id PK
        varchar nome UK
        varchar matricula UK
    }
    SERVICO {
        bigint id PK
        varchar nome UK
        varchar categoria
    }
    CONTRATO {
        bigint id PK
        bigint cliente_id FK
        bigint servico_id FK
        date data_contratacao
        date data_fim
        numeric valor
        boolean ativo
    }
    ESTATISTICA_LOTE {
        bigint id PK
        bigint lote_id FK
        timestamp gerado_em
        text resultado "JSON completo dos indicadores"
    }
    INSIGHTS {
        bigint id PK
        varchar tipo
        varchar descricao
        timestamp gerado_em
        bigint cliente_id FK
        bigint contrato_id FK
    }
    TELEMETRIAS {
        bigint id PK
        varchar evento
        varchar origem
        varchar mensagem
        timestamp data_hora
    }
```

Dois pontos do schema que explicam decisões do código:

- **`segmento` é texto, não chave estrangeira.** Não existe tabela `segmento`: a padronização
  acontece no caminho (`IND.` → `Indústria`), e guardar o texto final basta para agrupar.
- **`estatistica_lote.resultado` é `TEXT`, não `jsonb`.** O Python insere uma string pronta, e o
  Java a devolve ao front com `@JsonRawValue` — sem precisar conhecer cada campo. Se o Python
  passar a calcular uma estatística nova, ela chega ao front sem nenhuma alteração no Java.

### Diferenças em relação ao diagrama de classes

`diagrama_classes_v1.3_28-08-2026.png` traz `Consultor`, `Cliente`, `Contrato`, `Servico`,
`Insight` e `Telemetria`. O código acrescentou quatro classes que o diagrama não tem, e que o
fluxo real exigiu:

| Classe | Por que existe |
|---|---|
| `Usuario` + `Perfil` | Autenticação e autorização — o diagrama não previa login |
| `UploadLote` | Rastrear cada envio de planilha, com status e contadores |
| `EstatisticaLote` | Guardar o JSON de indicadores calculado pelo Python |

## Estrutura do repositório

```
planIQ/
├── FrontEnd/                 # ── CAMADA FRONT-END ──  (FrontEnd/README.md)
│   ├── package.json          #    Vue 3.5 · Vite 8 · Pinia · vue-router · Tailwind 4 · axios · xlsx
│   ├── vercel.json           #    rewrite de SPA para o createWebHistory
│   ├── .env.example          #    VITE_API_URL
│   └── src/
│       ├── views/            #    telas
│       ├── components/       #    Header, Sidebar, Footer, CardIndicador
│       ├── store/            #    Pinia: auth, upload, painel
│       ├── services/         #    api.js (axios) e formato.js
│       └── router/
├── BackEnd/                  # ── CAMADA BACK-END ──  (BackEnd/README.md)
│   ├── pom.xml               #    Java 17 · Spring Boot 4.1.1
│   ├── Dockerfile            #    build em duas etapas: Maven → JRE 17
│   └── src/main/java/com/example/Backend/
│       ├── controller/ service/ repository/ model/ dto/
│       ├── config/ security/ exception/
│       └── resources/application.properties
├── analytics-python/         # ── CAMADA CIÊNCIA DE DADOS ──  (analytics-python/README.md)
│   ├── api.py                #    rotas FastAPI
│   ├── limpeza.py analise.py insights.py banco.py main.py config.py
│   ├── estudo.py             #    script de estudo: gráficos com matplotlib
│   ├── EXPLICACAO.md         #    de qual aula veio cada parte do código
│   ├── Procfile              #    comando de inicialização
│   └── amostras/             #    clientes.json e clientes.csv
├── render.yaml               # blueprint do Render: declara os dois serviços
├── evidencias/               # prints de cada sprint
├── CienciaD/                 # legado: substituída por analytics-python/
└── diagrama_classes_v1.3_28-08-2026.png
```

Três builds independentes: `npm` em `FrontEnd/`, Maven em `BackEnd/` e `pip` em
`analytics-python/`.

## Como executar localmente

**Pré-requisitos:** Node.js 18+, Java 17+, Python 3.10+ e um PostgreSQL acessível.

A ordem importa: o back-end chama o Python no momento do upload, e o front-end não faz nada sem o
back-end.

### 1. Serviço Python — porta 8000

```bash
cd analytics-python
python -m venv .venv
.venv\Scripts\activate                 # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env                 # Linux/macOS: cp .env.example .env
#   preencha DB_HOST, DB_NAME, DB_USER, DB_PASSWORD
uvicorn api:app --port 8000
```

Confira em <http://localhost:8000/saude> — deve responder `{"status":"ok"}`. Documentação
interativa em <http://localhost:8000/docs>.

### 2. Back-end — porta 8080

Os segredos locais vão em `application-local.properties`, copiado do `.example` e já no
`.gitignore`:

```bash
cd BackEnd
copy src\main\resources\application-local.properties.example src\main\resources\application-local.properties
#   preencha DB_HOST, DB_USER, DB_PASSWORD, JWT_SECRET e ETL_KEY

.\mvnw.cmd spring-boot:run "-Dspring-boot.run.profiles=local"
# Linux/macOS: ./mvnw spring-boot:run -Dspring-boot.run.profiles=local
```

Confira em <http://localhost:8080/api/health>. Na primeira subida, o Hibernate cria as tabelas.

### 3. Front-end — porta 5173

```bash
cd FrontEnd
npm install
copy .env.example .env                 # VITE_API_URL=http://localhost:8080
npm run dev
```

Abra <http://localhost:5173>. O `CorsConfig` já libera `localhost:5173` e `127.0.0.1:5173` sem
precisar de variável nenhuma.

### Primeiro acesso

Duas formas de ter um administrador:

- **Com `ADMIN_EMAIL` e `ADMIN_PASSWORD`** no ambiente: o `AdminInicial` cria o `ADMIN` na
  primeira subida. A senha precisa ter de 8 a 72 caracteres, com letras e números — fora disso o
  seed é ignorado com um aviso no log. É idempotente: não troca a senha de um admin existente.
- **Sem essas variáveis:** o **primeiro usuário cadastrado** vira `ADMIN` automaticamente
  (`UsuarioService`).

## Variáveis de ambiente

O projeto usa o esquema **`DB_*`**: o Java compõe a URL JDBC a partir dele e o Python (SQLAlchemy)
lê os mesmos nomes. Um único conjunto serve aos dois serviços. **Não** use `SPRING_DATASOURCE_*`.

| Variável | Java | Python | Valor |
|---|:-:|:-:|---|
| `DB_HOST` | ✅ | ✅ | host do Neon, por exemplo `ep-xxxx.us-east-1.aws.neon.tech` |
| `DB_PORT` | ✅ | ✅ | `5432` |
| `DB_NAME` | ✅ | ✅ | `neondb` |
| `DB_USER` | ✅ | ✅ | usuário do banco |
| `DB_PASSWORD` | ✅ | ✅ | senha do banco |
| `DB_SSLMODE` | ✅ | ✅ | `require` — o Neon recusa conexão sem TLS |
| `DB_URL` | ✅ | — | opcional: URL JDBC inteira, em vez de compor com `DB_HOST`/`PORT`/`NAME` |
| `JWT_SECRET` | ✅ | — | **obrigatório, sem padrão: sem ele a aplicação não sobe.** Gere com `openssl rand -base64 48` |
| `JWT_EXPIRATION_MINUTES` | ✅ | — | validade do token; padrão `120` |
| `ETL_URL` | ✅ | — | `https://<python>/etl` — **com `/etl` no fim** |
| `ETL_KEY` | ✅ | — | precisa ser **igual** ao `ETL_API_KEY` do Python |
| `ETL_TIMEOUT_SECONDS` | ✅ | — | padrão `180`, largo para cobrir o *cold start* do Python |
| `ETL_API_KEY` | — | ✅ | o mesmo valor de `ETL_KEY` |
| `CORS_ORIGINS` | ✅ | — | URL da Vercel, **sem `/` no fim**; várias separadas por vírgula |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | ✅ | — | opcionais: criam o ADMIN na primeira subida |
| `PORT` | ✅ | ✅ | injetada pela plataforma de deploy |
| `VITE_API_URL` | — | — | no **front**: raiz da API, sem `/` no fim |

Nenhum segredo é versionado. Os arquivos de segredo são `BackEnd/.../application-local.properties`
e `analytics-python/.env`, ambos no `.gitignore` — para exemplos, edite os `.example`.

## Endpoints

### Back-end Java

| Método | Rota | Acesso | Função |
|---|---|---|---|
| `GET` | `/api/health` | Público | Diagnóstico de deploy |
| `POST` | `/api/auth/register` | Público | Cadastro |
| `POST` | `/api/auth/login` | Público | Login; devolve `{token, tipo, expiraEmMinutos, usuario}` |
| `GET` | `/api/auth/me` | Autenticado | Dados de quem está logado |
| `POST` | `/api/upload` | Autenticado | Envia o lote: valida, cria o lote e chama o ETL |
| `GET` | `/api/upload` | Autenticado | Histórico: os 20 lotes mais recentes |
| `GET` | `/api/dashboard` | Autenticado | Último lote `PROCESSADO` + o JSON de estatísticas |
| `POST` | `/api/clientes/validar` | Autenticado | Valida uma lista de clientes **sem gravar** |
| `GET` | `/api/clientes` | Autenticado | Carteira do último lote processado |
| `GET` | `/api/clientes/{id}` | Autenticado | Um cliente |
| `DELETE` | `/api/clientes/{id}` | Autenticado | Exclui um cliente |
| `GET`/`POST`/`PUT`/`DELETE` | `/api/consultores` | Autenticado | CRUD de consultores |
| `GET`/`POST`/`PUT`/`DELETE` | `/api/contratos` | Autenticado | CRUD de contratos |
| `GET`/`POST`/`PUT`/`DELETE` | `/api/servicos` | Autenticado | CRUD de serviços |
| `GET`/`POST`/`PUT`/`DELETE` | `/api/insights` | Autenticado | CRUD de insights |
| `GET`/`POST`/`PUT`/`DELETE` | `/api/telemetrias` | Autenticado | CRUD de telemetria |
| `GET`/`POST`/`PUT` | `/api/usuarios` | Autenticado | Gestão de contas |
| `DELETE` | `/api/usuarios/{id}` | **ADMIN** | Exclui uma conta |

Rotas autenticadas exigem `Authorization: Bearer <token>`. Erros saem sempre com a chave
`mensagem`, mais `campos` ou `erros` nos erros de validação.

### Serviço Python

| Método | Rota | Função |
|---|---|---|
| `GET` | `/saude` | Diagnóstico: `{"status": "ok"}` |
| `POST` | `/etl` | Processa e **grava** um lote. Chamado só pelo back-end |
| `POST` | `/testar` | Processa uma lista de linhas e devolve os indicadores, **sem gravar** |

## Deploy

Três serviços, porque o Python está no caminho crítico do upload.

```
┌───────────┐  ┌──────────────┐
│  Vercel   │─▶│ Render: JAR  │
│ Vue (CDN) │  │   /api/**    │
└───────────┘  └───┬──────┬───┘
  não dorme        │ ETL  │ JDBC
              ┌────▼────┐ │
              │ Render: │ │
              │ Python  │ │
              └────┬────┘ │
                   │ JDBC │
              ┌────▼──────▼──┐
              │   Neon (PG)  │
              └──────────────┘
```

| Peça | Plataforma | Observação |
|---|---|---|
| `FrontEnd/` | **Vercel** | Root Directory `FrontEnd/`, build `npm run build`. Não dorme |
| `BackEnd/` | **Render**, free, Docker | Health `/api/health`. Dorme após 15 min sem tráfego |
| `analytics-python/` | **Render**, free, runtime Python | Root `analytics-python/`, health `/saude`. Dorme |
| Banco | **Neon**, PostgreSQL free | `sslmode=require`. Suspende após ~5 min; o free não expira |

O `render.yaml` da raiz declara os dois serviços do Render, com todo segredo marcado como
`sync: false` — o painel pede o valor em vez de lê-lo do repositório, que é público.

**Crie o banco no Neon na mesma região dos serviços do Render.** O `render.yaml` usa `virginia`,
que é `us-east-1` na AWS — então o Neon vai em `us-east-1`. Banco em São Paulo com aplicação nos
Estados Unidos soma latência em toda consulta JDBC, e o ETL faz muitas.

### Ordem de publicação

1. ✅ Criar o projeto no Neon e anotar as `DB_*`.
2. ✅ Publicar o **Python** primeiro — o `ETL_URL` do JAR depende da URL dele.
3. ✅ Publicar o **JAR**; conferir `GET /api/health` sem token.
4. ⬜ Publicar o **front** na Vercel e cadastrar `CORS_ORIGINS` no JAR com a URL resultante.

### Estado em 30/11/2026

| Peça | Estado |
|---|---|
| Banco | **Neon**, projeto `planiq`, região `us-east-1`, plano free |
| `analytics-python` | **no ar** — `planiq-etl`, health `/saude` respondendo |
| `BackEnd` | **no ar** — `planiq-api`, health `/api/health` respondendo |
| `FrontEnd` | **pendente** |

Os dois serviços do Render vieram do `render.yaml` por Blueprint, então um `git push` na
`main` que altere o arquivo os reconfigura sozinho.

**O que falta, e por quê.** A Vercel não enxerga `giovanineves02/planIQ`: o GitHub App dela
não está instalado no repositório, e instalar numa conta pessoal só o dono consegue. O Render
funcionou porque o app dele já estava autorizado ali. Então o deploy do front depende de uma
destas três coisas:

1. o dono do repositório instalar o app da Vercel nele e importar o projeto;
2. um fork pessoal, que a Vercel importa sem depender de ninguém — ao custo de sincronizar o
   fork com a `main` antes de cada apresentação;
3. qualquer integrante publicar pela conta dele, com Root Directory `FrontEnd`.

Em qualquer dos três, depois do deploy **é obrigatório** cadastrar a URL resultante em
`CORS_ORIGINS` no serviço `planiq-api` do Render, senão o navegador bloqueia todas as chamadas.
O valor atual já cobre as prévias da Vercel (`https://planiq-*.vercel.app`); basta acrescentar
a URL de produção, separada por vírgula. E na Vercel, `VITE_API_URL` tem de ser
`https://planiq-api.onrender.com`, sem `/` no fim.

Uma conexão a conferir no primeiro upload: o banco só ganha tabelas quando a **API Java** sobe
(`ddl-auto=update`); o serviço Python não cria nenhuma. Como a API já subiu uma vez, o schema
existe.

### O que quebra o deploy se passar batido

| Erro | Sintoma |
|---|---|
| `JWT_SECRET` ausente | A aplicação não sobe. É proposital — melhor quebrar na largada que subir com segredo errado |
| `ETL_URL` sem o sufixo `/etl` | O POST não encontra a rota; só o host não resolve |
| `ETL_KEY` ≠ `ETL_API_KEY` | O Python responde 401 e o upload devolve a mensagem sobre a chave recusada |
| `CORS_ORIGINS` não cadastrado | O `CorsConfig` libera só `localhost:5173`: o front publicado toma erro de CORS em tudo |
| Memória da JVM no plano free | 512 MB, e em container a JVM usa 25% disso (~128 MB de heap) — aperto real. O `Dockerfile` já sobe para 75% |
| Versão do Python não fixada | `numpy`/`scipy`/`pandas` podem não ter *wheel* pronta; o build tenta compilar do zero e estoura. O `render.yaml` fixa 3.12 |
| Falta `sslmode=require` | O Neon rejeita conexão em texto claro |

### Cold start

Os dois serviços do Render dormem após 15 minutos sem tráfego, e o Neon suspende em cerca de 5.
O pior caso é um upload com tudo frio: o JAR acorda (~50 s), chama o Python, que também acorda
(~50 s). Isso cabe no `ETL_TIMEOUT_SECONDS=180`, então não quebra — só fica lento.

Mitigação: *ping* de 10 minutos em `/api/health` e `/saude`. Antes de apresentar, faça um upload
de teste para aquecer a cadeia inteira. O front na Vercel não dorme, então landing e login abrem
na hora.

## Documentação por camada

- [**Front-end**](FrontEnd/README.md) — Vue 3, Pinia, Axios, Vue Router, leitura da planilha e
  arquitetura das telas
- [**Back-end**](BackEnd/README.md) — Spring Boot, JWT, Bean Validation, pacotes, endpoints e
  integração com o Python
- [**Ciência de dados**](analytics-python/README.md) — pipeline do ETL, limpeza, estatísticas e
  gravação no banco

Complemento: [`analytics-python/EXPLICACAO.md`](analytics-python/EXPLICACAO.md) mapeia cada parte
do código Python para o conteúdo de aula que a originou.

## Equipe

| Integrante | Responsabilidade |
|---|---|
| Giovani Neves | Desenvolvedor full stack |
| Caio Gabriel | Desenvolvedor full stack |
| Pedro Henrique | Desenvolvedor full stack |
| Beatriz Camillo | Desenvolvedor full stack |
| Nicolas Miguel | Desenvolvedor full stack |
