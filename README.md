#PlanIQ

Sistema de importação e análise de planilhas, desenvolvido para projeto integrador 2° Semestre do curso de ADS.

## Objetivo da Sprint 2

Desenvolver e organizar o Front-End do sistema (Vue 3 navegável, com as telas Home, Login,
Dashboard, Upload e Relatórios) e preparar o projeto Spring Boot para que ele seja criado e
inicie corretamente.

## Tecnologias utilizadas

- **Front-End:** Vue 3, Vite, Vue Router, Pinia, Tailwind CSS, biblioteca `xlsx` (leitura de
  planilhas no navegador).
- **Back-End:** Java, Spring Boot (Web, Data JPA, Security, Validation), banco H2 em memória
  para desenvolvimento.
- **Ciência de Dados:** Python, FastAPI, NumPy, SciPy, Pandas, SQLAlchemy (pasta `analytics-python`).

## Versões principais

- Node.js 18+ / npm 9+
- Vue 3.5
- Vite 8
- Java 17
- Spring Boot 4.1.1 (via `spring-boot-starter-parent`)

## Como instalar as dependências do Front-End

```bash
cd FrontEnd
npm install
```

## Como executar o Front-End

```bash
cd FrontEnd
npm run dev
```

A aplicação sobe por padrão em `http://localhost:5173`.

## Como iniciar o projeto Spring Boot

```bash
cd BackEnd
./mvnw spring-boot:run
```

No Windows, use `mvnw.cmd spring-boot:run`. Nesta Sprint, o Back-End usa um banco H2 em
memória (configurado em `src/main/resources/application.properties`) apenas para garantir que
a aplicação inicie sem depender de um PostgreSQL externo.

## Como iniciar o serviço Python (analytics-python)

```bash
cd analytics-python
python -m venv .venv
.venv\Scripts\activate          # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env          # Linux/macOS: cp .env.example .env
uvicorn api:app --port 8000
```

No `.env`, use os mesmos dados de banco do Back-End (`DB_HOST`, `DB_NAME=planiq`, `DB_USER`,
`DB_PASSWORD`) e, se usar chave, `ETL_API_KEY` igual ao `ETL_KEY` do Back-End. O Spring Boot
chama o Python em `ETL_URL` (padrão `http://localhost:8000/etl`) depois de cada upload.
Detalhes em [analytics-python/README.md](analytics-python/README.md).

## Telas entregues

| Tela | Rota | Descrição |
| Home pública | `/` | Apresentação do PlanIQ, funcionalidades e botão "Entrar no Sistema". |
| Login | `/login` | Formulário de e-mail e senha para simular o acesso (sem autenticação real). |
| Dashboard | `/dashboard` | Cards de indicadores e gráfico de processamento com dados simulados. |
| Upload | `/upload` | Seleção/arraste de planilha (XLSX, XLS, CSV), com resumo e pré-visualização. |
| Relatórios | `/relatorios` | Cards e tabela com resumo de registros, vazios e duplicidades (dados simulados). |

A navegação entre Dashboard, Upload e Relatórios é feita pela Sidebar, disponível em toda a
área interna.

## Integrantes do grupo e responsabilidades



| Integrante | Responsabilidade |
| Giovani Neves |Desenvolvedor Full stack|
| Caio Gabriel | Desenvolvedor Full stack|
| Pedro Henrique | Desenvolvedor Full stack|
| Beatriz Camillo | Desenvolvedor Full stack|
| Nicolas Miguel | Desenvolvedor Full stack|

