# PlanIQ · Ciência de dados (Python)

Serviço de **ETL e estatística** do PlanIQ. Recebe do back-end Java as linhas da planilha já validadas, **limpa e padroniza** os dados, **calcula as estatísticas** da carteira, **escreve as análises em português** e **grava tudo no PostgreSQL**. O dashboard do front-end exibe exatamente o que este serviço gravou.

| | Produção | Local |
|---|---|---|
| Health check | https://planiq-etl.onrender.com/saude | http://localhost:8000/saude |
| Swagger UI (testar as rotas) | https://planiq-etl.onrender.com/docs | http://localhost:8000/docs |
| ReDoc (especificação) | https://planiq-etl.onrender.com/redoc | http://localhost:8000/redoc |

[← Voltar ao README geral](../README.md)

---

## Sumário

1. [Stack](#stack)
2. [Estrutura](#estrutura)
3. [Pipeline e ciclo do lote](#pipeline-e-ciclo-do-lote)
4. [API](#api)
5. [Limpeza e padronização](#limpeza-e-padronização-limpezapy)
6. [Regras de descarte](#regras-de-descarte)
7. [Estatísticas](#estatísticas-analisepy)
8. [Análises em texto](#análises-em-texto-insightspy)
9. [Gravação no banco](#gravação-no-banco-bancopy)
10. [Configuração](#configuração)
11. [Como rodar](#como-rodar)
12. [Testes](#testes)
13. [Deploy](#deploy)

---

## Stack

| Pacote | Uso no projeto |
|---|---|
| **FastAPI** | Cria a API HTTP (`/saude`, `/etl`, `/testar`) e gera o Swagger e o ReDoc automaticamente |
| **Uvicorn** | Servidor ASGI que mantém a API no ar |
| **Pydantic** | Valida o corpo do `POST /etl` (classe `Pedido`); instalado junto com o FastAPI |
| **NumPy** | Média, mediana, desvio padrão, quartis, histograma |
| **SciPy** | Z-score do intervalo de confiança (`norm.ppf`) e correlações de Pearson e Spearman |
| **statistics** (biblioteca padrão) | Moda (`multimode`) |
| **pandas** | Leitura do `.csv` de exemplo no `estudo.py` |
| **Matplotlib** | Gráficos do `estudo.py` |
| **SQLAlchemy** | Conexão, transações e SQL parametrizado |
| **psycopg 3** | Driver do PostgreSQL usado pelo SQLAlchemy |
| **python-dotenv** | Lê o arquivo `.env` |

Versões mínimas em [`requirements.txt`](requirements.txt). Requer **Python 3.10 ou superior**.

> O núcleo do ETL (`limpeza.py`, `analise.py`, `insights.py`) foi escrito com o que é visto nas aulas de Ciência de Dados: listas, dicionários, `for`, `if`, NumPy, SciPy e `statistics`. A tabela de dados é guardada como **dicionário de listas** (`{"coluna": [valores]}`). FastAPI, Pydantic e SQLAlchemy existem só para o Python conversar com o Java e com o banco. O arquivo [`EXPLICACAO.md`](EXPLICACAO.md) relaciona cada trecho com a aula de origem.

---

## Estrutura

```
analytics-python/
├── api.py               # rotas HTTP e conferência da chave X-ETL-Key
├── main.py              # processar_lote(): reserva o lote → limpeza → análise → gravação
├── limpeza.py           # TRANSFORMAÇÃO: limpa, padroniza, converte tipos, descarta linhas inválidas
├── analise.py           # ANÁLISE: estatísticas, agrupamentos, boxplot, histograma, IC, correlação
├── insights.py          # frases de análise em português
├── banco.py             # CARGA: único módulo que acessa o banco
├── config.py            # lê o .env e monta a URL de conexão
├── testar_conexao.py    # confere se o .env dá acesso ao banco
├── estudo.py            # roda o ETL sem banco e sem API, com gráficos
├── amostras/
│   ├── clientes.csv     # planilha de exemplo (33 linhas, com erros de propósito)
│   └── clientes.json    # 2 linhas no formato do /testar
├── EXPLICACAO.md        # explicação didática, arquivo por arquivo
├── requirements.txt     # dependências
├── Procfile             # comando de start no deploy
└── .env.example         # modelo das variáveis de ambiente
```

---

## Pipeline e ciclo do lote

```mermaid
flowchart TD
    J["BackEnd Java<br/>POST /etl + X-ETL-Key"] --> A["api.py<br/>confere a chave e o corpo (Pydantic)"]
    A -->|"chave errada"| E401["401"]
    A -->|"sem linhas"| E422["422"]
    A --> M["main.py · processar_lote()"]
    M --> R["banco.py · reservar_lote()<br/>AGUARDANDO_ETL → PROCESSANDO"]
    R -->|"lote não encontrado<br/>ou já processado"| E500["500"]
    R --> L["limpeza.py · tratar()<br/>limpa, padroniza, descarta"]
    L --> AN["analise.py · calcular()<br/>estatísticas e agrupamentos"]
    AN --> I["insights.py · gerar_insights()<br/>frases em português"]
    I --> G["banco.py · gravar_resultado()<br/>uma transação só"]
    G --> DB[("PostgreSQL<br/>cliente · consultor · servico<br/>contrato · estatistica_lote")]
    G --> OK["lote → PROCESSADO<br/>200 {ok: true, loteId}"]
    L -. "exceção" .-> ERR["banco.py · marcar_erro()<br/>lote → ERRO com o motivo"]
    AN -. "exceção" .-> ERR
    G -. "exceção" .-> ERR
    ERR --> E500
```

### Status do lote

```mermaid
stateDiagram-v2
    [*] --> AGUARDANDO_ETL: Java cria o lote
    AGUARDANDO_ETL --> PROCESSANDO: Python reserva (UPDATE ... WHERE status = 'AGUARDANDO_ETL')
    PROCESSANDO --> PROCESSADO: gravação concluída
    PROCESSANDO --> ERRO: falha na limpeza, análise ou gravação
    AGUARDANDO_ETL --> ERRO: Java não conseguiu falar com o Python
    PROCESSADO --> [*]
    ERRO --> [*]
```

- A **reserva** só muda o lote se ele ainda estiver em `AGUARDANDO_ETL`. Isso impede que o mesmo lote seja processado duas vezes, mesmo que o Java repita a chamada.
- Se qualquer etapa falhar, o lote vira `ERRO` com o motivo (até 480 caracteres), que aparece no histórico de envios do front.
- O serviço **não devolve as estatísticas** ao Java: ele grava no banco e responde só que terminou. O Java lê o resultado do banco quando o dashboard pede.

---

## API

| Método | Rota | Quem chama | Função |
|---|---|---|---|
| `GET` | `/saude` | monitoramento, deploy | Responde `{"status":"ok"}` |
| `POST` | `/etl` | **somente o Java** | Processa e grava um lote |
| `POST` | `/testar` | desenvolvedor (Swagger) | Limpa e calcula uma lista de linhas, **sem gravar** no banco |

### `POST /etl`

**Cabeçalho:** `X-ETL-Key` com o mesmo valor de `ETL_API_KEY`. Se a variável estiver vazia, a chave não é exigida (use só para estudo local).

**Corpo:**

| Campo | Tipo | Descrição |
|---|---|---|
| `loteId` | inteiro | Id do lote que o Java criou em `upload_lote` |
| `recebidas` | inteiro | Total de linhas da planilha, válidas e inválidas (vai para o relatório de qualidade) |
| `linhas` | lista de objetos | Linhas aprovadas, com as colunas da planilha em `snake_case` (camelCase também é aceito e convertido) |

```json
{
  "loteId": 12,
  "recebidas": 33,
  "linhas": [
    { "codigo_cliente": "PIQ001", "nome_cliente": "Metalúrgica Horizonte", "consultor": "Ana Souza",
      "segmento": "Indústria", "nivel_cliente": "A", "faturamento_anual": 1850000.0,
      "servicos_contratados": "Internet Dedicada;Firewall", "data_contratacao": "2025-01-15",
      "cidade": "Campinas", "uf": "SP" }
  ]
}
```

**Respostas:**

| Código | Situação |
|---|---|
| `200` | `{"ok": true, "loteId": 12}`: lote processado e gravado |
| `401` | `X-ETL-Key` ausente ou diferente de `ETL_API_KEY` |
| `422` | Lista de linhas vazia (ou corpo fora do formato, validado pelo Pydantic) |
| `500` | Lote não encontrado / já processado, ou falha no ETL. O `detail` traz o motivo e o lote fica `ERRO` |

### `POST /testar`

Recebe uma **lista** de linhas (o mesmo formato de [`amostras/clientes.json`](amostras/clientes.json)), executa `tratar()` e `calcular()` e devolve o JSON completo de estatísticas. Não abre conexão com o banco: é o jeito mais rápido de conferir uma mudança na limpeza ou nos cálculos.

---

## Limpeza e padronização (`limpeza.py`)

A função `tratar(linhas)` percorre linha por linha em seis passos e devolve um dicionário com a tabela limpa (`tratado`), as linhas recusadas com o motivo (`rejeitadas`), contadores de correções e o mapa "como estava escrito → como ficou" dos segmentos.

| Passo | O que faz |
|---|---|
| 1. Nomes das colunas | `codigoCliente` → `codigo_cliente` (aceita o JSON em camelCase) |
| 2. Limpeza de texto | Remove espaços nas pontas e repetidos; célula vazia, `NaN` ou só espaços vira `None` |
| 3. Padronização | Código e nível em maiúsculas, consultor em nome próprio, segmento e serviços pelo dicionário de sinônimos, UF em maiúsculas |
| 4. Conversão de tipos | Faturamento vira `float`, data vira `date` |
| 5. Validação | Anota todos os motivos de recusa da linha |
| 6. Separação | Linha sem motivo entra na tabela; linha com motivo vai para `rejeitadas` |

### Textos

| Antes | Depois | Regra |
|---|---|---|
| `"  ana   souza "` | `"ana souza"` | `split()` + `" ".join()`: tira espaços das pontas e repetidos |
| `""`, `"   "`, `NaN` | `None` | Célula vazia é tratada como ausente |
| `"piq001"` | `"PIQ001"` | Código em maiúsculas |
| `"b"` | `"B"` | Nível em maiúsculas |
| `"sp"` | `"SP"` | UF com 2 letras vira maiúscula |
| `"São Paulo"` (na coluna UF) | `None` | UF inválida é descartada, mas **não recusa a linha** (campo opcional) |

### Nomes próprios e preposições

O consultor passa pela função `titulo()`: cada palavra começa com maiúscula, **exceto as partículas** `de`, `da`, `do`, `das`, `dos` e `e` quando não são a primeira palavra.

| Antes | Depois |
|---|---|
| `ANA SOUZA` | `Ana Souza` |
| `bruno alves` | `Bruno Alves` |
| `MARIA DA SILVA` | `Maria da Silva` |
| `joão dos santos e silva` | `João dos Santos e Silva` |

### Sinônimos de segmento

O texto é **simplificado** (minúsculas, sem acento, pontuação vira espaço) e procurado no dicionário `SEGMENTOS`:

| Escrito na planilha | Chave simplificada | Segmento oficial |
|---|---|---|
| `IND.`, `Ind`, `Industria`, `Industrial`, `Indústria` | `ind`, `industria`, `industrial` | **Indústria** |
| `COM`, `Comercio`, `comercio`, `Comércio` | `com`, `comercio` | **Comércio** |
| `serv`, `Servico`, `Serviços` | `serv`, `servico`, `servicos` | **Serviços** |
| `saude`, `Saude`, `saúde` | `saude` | **Saúde** |
| `EDU`, `Edu`, `educacao` | `edu`, `educacao` | **Educação** |
| `TI`, `tec`, `Tecnologia` | `ti`, `tec`, `tecnologia` | **Tecnologia** |

Segmento fora do dicionário **recusa a linha** (ex.: `Agro`, `Varejo`). O front e o Java usam **exatamente a mesma lista**, então na prática essa linha já é barrada no relatório do front; ao mudar o dicionário aqui, mude também `FrontEnd/src/stores/uploadStore.js` e `ClienteValidacaoService.java`. Na amostra `clientes.csv`, 22 grafias diferentes viram 6 segmentos oficiais e 21 valores são corrigidos.

### Serviços

A lista é separada por `;`, cada item é limpo, procurado no dicionário `SERVICOS` e **as repetições são removidas**:

| Antes | Depois |
|---|---|
| `"backup; Firewall;;BACKUP; mpls"` | `["Backup", "Firewall", "MPLS"]` |
| `"internet dedicada;LINK EMPRESARIAL"` | `["Internet Dedicada", "Link Empresarial"]` |
| `"cloud;"` | `["Cloud"]` |
| `"suporte remoto"` (fora do dicionário) | `["Suporte Remoto"]`: aceito, só com as maiúsculas ajustadas |

Serviços oficiais: Internet Dedicada, Link Empresarial, Firewall, Backup, MPLS e Cloud. Cada serviço da lista vira um **contrato** no banco.

### Valores monetários

`converter_numero()` remove `R$` e espaços e decide qual símbolo é o separador decimal:

| Antes | Depois | Regra |
|---|---|---|
| `1850000` (número) | `1850000.0` | Já é número |
| `"R$ 1.850.000,50"` | `1850000.5` | Ponto e vírgula: o **último** é o decimal (formato brasileiro) |
| `"1,850,000.50"` | `1850000.5` | Ponto por último: formato americano |
| `"1850,50"` | `1850.5` | Uma vírgula só: decimal |
| `"940.000"` | `940000.0` | Só pontos com grupos de 3 dígitos: separador de milhar |
| `"abc"`, `"12x"` | `None` | Caractere fora de `0-9 . , -` |

### Datas

| Antes | Depois | Regra |
|---|---|---|
| `"2025-01-15"` | `date(2025, 1, 15)` | Formato ISO |
| `"2025-01-15T10:00"` | `date(2025, 1, 15)` | Hora ignorada (usa os 10 primeiros caracteres) |
| `"15/01/2025"` | `date(2025, 1, 15)` | Formato brasileiro |
| `"31/02/2025"` | `None` | Data inexistente (`ValueError`) |
| `"15-01"` | `None` | Partes faltando |

Cada data também gera a coluna `mes` (`"2025-01"`), usada na série mensal.

---

## Regras de descarte

Uma linha é **recusada** (não vai para o banco) quando tiver qualquer um dos motivos abaixo. Todos os motivos da linha são anotados juntos.

| Regra | Motivo registrado |
|---|---|
| Campo obrigatório vazio ou que não pôde ser convertido: `codigo_cliente`, `nome_cliente`, `consultor`, `segmento`, `nivel_cliente`, `faturamento_anual`, `servicos_contratados`, `data_contratacao` | `<coluna>: vazio ou inválido` |
| Segmento fora do dicionário de sinônimos | `segmento: 'Agro' não reconhecido` |
| Nível diferente de A, B ou C | `nivel_cliente: 'D' fora de A/B/C` |
| Faturamento negativo | `faturamento_anual: negativo` |
| Código repetido no mesmo lote (vale a primeira ocorrência) | `codigo_cliente: duplicado` |

`cidade` e `uf` são opcionais. Exemplo real da amostra `clientes.csv`:

```
linha 32 - segmento: 'Agro' não reconhecido
linha 33 - codigo_cliente: duplicado
linha 34 - consultor: vazio ou inválido | data_contratacao: vazio ou inválido
           | nivel_cliente: 'D' fora de A/B/C | faturamento_anual: negativo
```

O front e o Java aplicam as mesmas regras antes do envio, então no fluxo normal nenhuma linha chega aqui para ser recusada; a limpeza do Python é a **última proteção** para chamadas que não passaram pelas outras camadas. Se houver recusas, a quantidade entra na mensagem do lote (`ETL concluído: 28 clientes tratados, 2 linhas recusadas na limpeza.`).

---

## Estatísticas (`analise.py`)

`calcular(res, linhas_recebidas)` recebe a tabela limpa e devolve um dicionário (que vira o JSON gravado em `estatistica_lote.resultado`) com os blocos abaixo.

### Medidas resumo do faturamento anual

| Medida | Como é calculada | Chave no JSON |
|---|---|---|
| Total de clientes | `len(valores)` | `resumo.totalClientes` |
| Faturamento total | `sum(valores)` | `resumo.faturamentoTotal` |
| **Média** | `np.mean` | `resumo.media` |
| **Mediana** | `np.median` | `resumo.mediana` |
| **Desvio padrão** amostral | `np.std(valores, ddof=1)`: divide por *n − 1* | `resumo.desvioPadrao` |
| Mínimo e máximo | `min`, `max` | `resumo.minimo`, `resumo.maximo` |
| **Amplitude** | máximo − mínimo | derivada de `minimo` e `maximo` |
| **Quartis** Q1 e Q3 | `np.percentile(valores, 25)` e `75` | `resumo.q1`, `resumo.q3` |
| Intervalo interquartil | Q3 − Q1 | `boxplot.intervaloInterquartil` |
| **Coeficiente de variação** | desvio padrão ÷ média | `resumo.coeficienteVariacao` |
| Moda | `statistics.multimode` (no empate, a primeira em ordem alfabética) | `segmentoMaisFrequente`, `nivelMaisFrequente`, `servicoMaisContratado` |
| Média de serviços por cliente | `np.mean(qtd_servicos)` | `resumo.mediaServicosPorCliente` |

Com 1 cliente só, o desvio padrão e o coeficiente de variação ficam `null` (não existem com um valor).

### Demais blocos

| Bloco | Conteúdo | Chave |
|---|---|---|
| Por segmento, nível e consultor | Clientes, % de clientes, faturamento total, % do faturamento, média, mediana, desvio, mínimo e máximo de cada grupo | `porSegmento`, `porNivel`, `porConsultor` |
| Por serviço | Clientes que contrataram, % e faturamento médio | `porServico` |
| Por mês | Contratações, faturamento e total acumulado, **incluindo os meses sem contratação** | `porMes` |
| Boxplot | Q1, mediana, Q3, intervalo interquartil, limites `LI = max(mín, Q1 − 1,5·IQ)` e `LS = min(máx, Q3 + 1,5·IQ)` e a lista de **outliers** | `boxplot` |
| Histograma | Número de classes pela **regra de Sturges** `k = 1 + 3,32·log₁₀(n)` e as faixas com frequência absoluta e relativa | `histograma` |
| Intervalo de confiança 95% | `média ± Z · s / √n`, com `Z = norm.ppf(0,975) ≈ 1,96` | `intervaloConfianca` |
| Correlação | **Pearson** e **Spearman** entre a quantidade de serviços e o faturamento, com p-valor e interpretação (forte ≥ 0,7; moderada ≥ 0,4; fraca abaixo) | `correlacao` |
| Maiores clientes | Os 5 de maior faturamento | `topClientes` |
| Qualidade | Linhas recebidas, válidas e inválidas; quantos segmentos, consultores e níveis foram corrigidos; mapa das grafias originais de segmento | `qualidade` |
| Frases | Análises em português | `insights` |

### Resultado com a amostra `clientes.csv` (33 linhas → 30 válidas)

| Indicador | Valor |
|---|---|
| Faturamento total | R$ 40.490.000,00 |
| Média | R$ 1.349.666,67 |
| Mediana | R$ 670.000,00 |
| Desvio padrão | R$ 2.707.034,56 |
| Mínimo / máximo (amplitude) | R$ 60.000,00 / R$ 15.000.000,00 (R$ 14.940.000,00) |
| Q1 / Q3 | R$ 217.500,00 / R$ 1.412.500,00 |
| Coeficiente de variação | 2,006 (carteira muito heterogênea) |
| Outliers do boxplot | 1 (Data Center Norte, R$ 15 milhões) |
| Classes do histograma (Sturges) | 6 |
| IC 95% da média | R$ 380.984,59 a R$ 2.318.348,74 |
| Pearson / Spearman | 0,722 / 0,890 (correlação forte e positiva) |

A média bem acima da mediana e o coeficiente de variação acima de 1 mostram que **poucos clientes grandes puxam a média para cima**: por isso o dashboard destaca a mediana como o valor do cliente típico.

---

## Análises em texto (`insights.py`)

`gerar_insights()` transforma os números em frases, formatando valores em reais (`R$ 1.349.666,67`) e percentuais com vírgula. Saída real da amostra:

1. O segmento Comércio concentra a maior carteira: 7 clientes (23,3%).
2. A média de faturamento (R$ 1.349.666,67) é maior que a mediana (R$ 670.000,00): poucos clientes muito grandes puxam a média para cima, então a mediana descreve melhor o cliente típico.
3. Pelo boxplot, 1 cliente(s) ficaram fora dos limites (R$ 60.000,00 a R$ 3.205.000,00) e são outliers: Data Center Norte.
4. Com 95% de confiança, a média de faturamento dos clientes fica entre R$ 380.984,59 e R$ 2.318.348,74.
5. Os 9 clientes nível A representam 77,4% do faturamento total, com apenas 30,0% dos clientes.
6. Bruno Alves é o consultor com maior faturamento sob gestão (R$ 20.675.000,00, 7 clientes).
7. Backup é o serviço mais contratado: presente em 14 clientes (46,7%).
8. O pico de contratações foi em 03/2025, 11/2025 (3 por mês).
9. Correlação forte positiva entre a quantidade de serviços e o faturamento (r de Pearson = 0,722).

A regra da frase 2: se a média passa da mediana em mais de 10%, a carteira é assimétrica; senão, é descrita como equilibrada.

---

## Gravação no banco (`banco.py`)

Único módulo que acessa o banco. Usa SQL parametrizado (`text()` com `:parametros`), o que evita SQL injection.

| Função | O que faz |
|---|---|
| `criar_engine()` | Abre o pool de conexões com `pool_pre_ping=True` (testa a conexão antes de usar; útil quando o banco "dorme"). A API cria a engine só no primeiro uso |
| `reservar_lote()` | `UPDATE upload_lote SET status='PROCESSANDO' WHERE id=:id AND status='AGUARDANDO_ETL'` |
| `marcar_erro()` | Lote → `ERRO` com o motivo |
| `gravar_resultado()` | Grava tudo em **uma única transação** (`engine.begin()`): ou o lote inteiro entra, ou nada muda |

Dentro de `gravar_resultado()`:

1. Apaga clientes e estatísticas anteriores do mesmo lote (reprocessar substitui o resultado).
2. Para cada cliente, busca ou cria o **consultor** (`INSERT ... ON CONFLICT (nome) DO NOTHING`) e grava o **cliente** com `RETURNING id`.
3. Para cada serviço do cliente, busca ou cria o **serviço** e grava um **contrato** com a data de contratação.
4. Grava o JSON completo das estatísticas em `estatistica_lote.resultado`.
5. Muda o lote para `PROCESSADO` com a mensagem `ETL concluído: N clientes tratados...`.

Os textos são cortados no tamanho de cada coluna (código 60, nome 255, consultor e serviço 120, segmento 40). As tabelas são criadas pelo Hibernate quando o [back-end Java](../BackEnd/README.md) sobe; o Python não cria estrutura.

---

## Configuração

Copie `.env.example` para `.env` (o `.env` está no `.gitignore`) e preencha:

| Variável | Padrão se vazia | Descrição |
|---|---|---|
| `DB_HOST` | `localhost` | Servidor do banco (no Neon, o host da string de conexão: `ep-xxxx.us-east-1.aws.neon.tech`) |
| `DB_PORT` | `5432` | Porta |
| `DB_NAME` | `planiq` | Nome do banco (o mesmo do Java) |
| `DB_USER` / `DB_PASSWORD` | `planiq` / `planiq123` | Credenciais |
| `DB_SSLMODE` | `prefer` | Use `require` no Neon — ele recusa conexão sem TLS |
| `ETL_API_KEY` | vazio (sem chave) | Chave exigida em `X-ETL-Key`; deve ser igual ao `ETL_KEY` do Java |

`config.py` monta a URL `postgresql+psycopg://USUARIO:SENHA@HOST:PORTA/BANCO?sslmode=...` com `sqlalchemy.engine.URL.create`, que escapa caracteres especiais da senha.

---

## Como rodar

```bash
cd analytics-python
python -m venv .venv
.venv\Scripts\activate                 # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env                 # Linux/macOS: cp .env.example .env
uvicorn api:app --port 8000            # use --reload durante o desenvolvimento
```

O serviço fica em http://localhost:8000, com o Swagger em http://localhost:8000/docs. No Java, `ETL_URL` deve apontar para `http://localhost:8000/etl`.

---

## Testes

| # | Teste | Comando | Precisa de |
|---|---|---|---|
| 1 | ETL completo, sem banco e sem API, com gráficos | `python estudo.py` | só as dependências |
| 2 | Conexão com o banco | `python testar_conexao.py` | `.env` preenchido |
| 3 | Cálculo pela API, sem gravar | Swagger → `POST /testar` com o conteúdo de `amostras/clientes.json` | serviço no ar |
| 4 | Fluxo completo | Enviar `amostras/clientes.csv` pela tela **Enviar planilha** do front | os três serviços e o banco |

**1. `estudo.py`** lê `amostras/clientes.csv` com o pandas, roda `tratar()` e `calcular()`, mostra no terminal as linhas recusadas, as medidas resumo, o boxplot e o histograma, e desenha os gráficos com o Matplotlib. Esperado: 33 linhas lidas, 30 válidas, 3 recusadas.

**2. `testar_conexao.py`** mostra a versão do PostgreSQL e quantos lotes existem, ou explica que as tabelas ainda não foram criadas (suba o Java uma vez).

**3. `POST /testar`** com as 2 linhas de `clientes.json`: média e mediana iguais a **R$ 1.135.000,00**, segmentos `IND.` → `Indústria` e `Comercio` → `Comércio`, consultor `carlos lima` → `Carlos Lima`.

```bash
curl -X POST http://localhost:8000/testar -H "Content-Type: application/json" -d @amostras/clientes.json
```

**4. Fluxo completo:** depois do envio, o lote aparece como `PROCESSADO` no histórico e o dashboard mostra os valores da tabela [Resultado com a amostra](#resultado-com-a-amostra-clientescsv-33-linhas--30-válidas). Como o front barra as 3 linhas inválidas antes do envio (`Agro`, código repetido e a linha com vários erros), chegam 30 ao Python, que aceita todas: a mensagem do lote fica `ETL concluído: 30 clientes tratados.`

---

## Deploy

O serviço usa a pasta `analytics-python/` como raiz. O comando de start está no [`Procfile`](Procfile):

```
web: uvicorn api:app --host 0.0.0.0 --port ${PORT:-8000}
```

Na plataforma de deploy são cadastradas as variáveis `DB_*` (com `DB_SSLMODE=require`) e `ETL_API_KEY`. Depois do deploy, confira `/saude` e `/docs`, e aponte o `ETL_URL` do back-end para o endereço `/etl` deste serviço.

[← Voltar ao README geral](../README.md)
