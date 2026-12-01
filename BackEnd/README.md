# PlanIQ · Back-end (Java)

API REST do PlanIQ em **Spring Boot**. É a camada de **segurança e de regras de negócio**: identifica quem está chamando, decide o que cada pessoa pode fazer, valida de novo tudo o que chega do navegador e entrega as linhas aprovadas ao serviço de análise em Python.

| | Produção | Local |
|---|---|---|
| Raiz da API | https://planiq-api.onrender.com/api | http://localhost:8080/api |
| Health check | https://planiq-api.onrender.com/api/health | http://localhost:8080/api/health |

[← Voltar ao README geral](../README.md)

---

## Sumário

1. [Stack](#stack)
2. [Funções da camada e regra de ouro](#funções-da-camada-e-regra-de-ouro)
3. [Arquitetura em camadas](#arquitetura-em-camadas)
4. [Mapa de classes](#mapa-de-classes)
5. [Endpoints](#endpoints)
6. [Segurança: autenticação e autorização](#segurança-autenticação-e-autorização)
7. [Validação no servidor](#validação-no-servidor)
8. [Integração com o Python](#integração-com-o-python)
9. [Tratamento centralizado de erros](#tratamento-centralizado-de-erros)
10. [Configuração](#configuração)
11. [Como rodar](#como-rodar)
12. [Deploy](#deploy)
13. [Testando com curl](#testando-com-curl)

---

## Stack

| Tecnologia | Versão | Uso no projeto |
|---|---|---|
| Java | 17 (definido no `pom.xml`; roda em 17 ou superior) | Linguagem |
| Spring Boot | 4.1.1 | Base da aplicação, configuração automática, servidor Tomcat embutido |
| Spring Web MVC (`spring-boot-starter-webmvc`) | 4.1 | Controllers REST, conversão JSON (Jackson), `RestClient` para chamar o Python |
| Spring Security | 7 (via Boot 4.1) | Filtro JWT, regras de acesso por rota e perfil, BCrypt |
| Spring Data JPA + Hibernate | via Boot 4.1 | Entidades, repositórios e criação das tabelas (`ddl-auto=update`) |
| Bean Validation (Jakarta Validation) | via `spring-boot-starter-validation` | `@NotBlank`, `@Email`, `@Pattern`, `@Positive` nos DTOs |
| Auth0 **java-jwt** | 4.5.0 | Gera e confere o token JWT (HMAC-SHA256) |
| Driver JDBC PostgreSQL | via Boot 4.1 | Conexão com o PostgreSQL (Neon em produção) |
| Maven Wrapper (`mvnw`) | Maven 3.9 | Build sem instalar o Maven |

> **Biblioteca JWT:** o projeto usa a **java-jwt da Auth0** (`com.auth0:java-jwt`), não a JJWT. As duas cumprem o mesmo papel (assinar e validar tokens); a escolha não muda o formato do token.

---

## Funções da camada e regra de ouro

### O que o back-end faz

| # | Função | Como | Classes principais |
|---|---|---|---|
| 1 | **Autenticação** | Cadastro com senha em hash BCrypt; login troca e-mail + senha por um token JWT | `AuthController`, `UsuarioService`, `TokenService` |
| 2 | **Autorização** | Filtro lê o token em toda requisição; regras por rota e por perfil (`USER`/`ADMIN`) | `SecurityFilter`, `SecurityConfig` |
| 3 | **Validação no servidor** | Bean Validation em cada linha + regras do lote inteiro (código repetido, limite de 5000) | `ClienteDTO`, `ClienteValidacaoService` |
| 4 | **Chamada ao Python** | Cria o lote e envia as linhas aprovadas para `POST /etl` com a chave `X-ETL-Key` | `UploadService`, `EtlClient` |
| 5 | **Leitura para as telas** | Entrega o dashboard, a carteira e o histórico de envios lendo o que o Python gravou | `PainelService`, `ClienteService` |

### Regra de ouro: *never trust the client*

Tudo o que roda no navegador pode ser alterado: dá para desligar o JavaScript, editar a requisição no DevTools ou chamar a API direto pelo Postman ou Thunder Client. Por isso o back-end **refaz todas as validações** que o front já fez e só confia no que ele mesmo conferiu:

- o corpo da requisição é convertido em **DTOs** (`record`) com anotações de validação: campos que não existem no DTO (como `id` ou `perfil`) são simplesmente ignorados;
- a identidade vem **do token**, nunca de um id enviado no corpo ou na URL (`@AuthenticationPrincipal`);
- o filtro **busca o usuário no banco a cada requisição**: uma conta excluída deixa de funcionar na hora, mesmo com um token ainda dentro da validade;
- respostas nunca devolvem a entidade `Usuario`: saem como `UsuarioRespostaDTO`, sem o hash da senha.

### O que o back-end grava

O Java **não grava nenhum dado analítico**: clientes, contratos e estatísticas são gravados exclusivamente pelo Python. No fluxo normal de uso, o Java escreve apenas:

| Tabela | O que o Java grava | Por quê |
|---|---|---|
| `usuarios` | Cadastro, edição e exclusão de contas | É o dono da autenticação |
| `upload_lote` | Cria o lote como `AGUARDANDO_ETL` e marca `ERRO` se o Python não responder | O Python precisa de um id de lote para gravar os clientes; o status permite acompanhar o processamento |
| `telemetrias` | Um registro por upload concluído ou com erro | Log de eventos |

O Java também **cria a estrutura** de todas as tabelas (entidades JPA + `ddl-auto=update`) e expõe CRUDs auxiliares de `consultor`, `servico`, `contrato`, `insights` e `telemetrias`, além da exclusão de clientes. As telas do front usam apenas a listagem e a exclusão de clientes.

---

## Arquitetura em camadas

Cada pacote tem uma responsabilidade, e uma camada só chama a de baixo:

```
BackEnd/
├── pom.xml                                   # dependências (Maven)
├── mvnw, mvnw.cmd                            # Maven Wrapper
└── src/main/
    ├── resources/
    │   ├── application.properties            # configuração (lê variáveis de ambiente)
    │   └── application-local.properties.example  # modelo dos segredos locais
    └── java/com/example/Backend/
        ├── BackendApplication.java           # main: sobe o servidor
        ├── controller/   # recebe HTTP, valida o corpo (@Valid), devolve status e JSON
        ├── service/      # regras de negócio, validação do lote, token, chamada ao Python
        ├── repository/   # interfaces Spring Data JPA (consultas ao banco)
        ├── model/        # entidades JPA (= tabelas)
        ├── dto/          # records com o formato do JSON que entra e sai
        ├── security/     # SecurityFilter: lê o token em toda requisição
        ├── exception/    # GlobalExceptionHandler e exceções próprias
        └── config/       # SecurityConfig, CorsConfig, AdminInicial
```

```mermaid
flowchart LR
    F["FrontEnd<br/>(Axios)"] -->|"HTTP + JSON<br/>Bearer token"| SF["security<br/>SecurityFilter"]
    SF --> C["controller"]
    C -->|"DTO validado"| S["service"]
    S --> R["repository"]
    R --> M["model<br/>(@Entity)"]
    M --> DB[("PostgreSQL")]
    S -->|"POST /etl"| PY["analytics-python"]
    C -.->|"exceções"| EH["exception<br/>GlobalExceptionHandler"]
    CFG["config<br/>SecurityConfig · CorsConfig"] -.-> SF
```

### Princípios aplicados

| Princípio | Onde aparece |
|---|---|
| **Controller magro** | Os controllers só recebem o pedido, chamam um service e escolhem o status HTTP. Nenhuma regra de negócio mora neles |
| **Injeção de dependência por construtor** | Controllers, services, `SecurityFilter`, `EtlClient` e `AdminInicial` recebem as dependências no construtor (campos `final`), o que deixa claro do que cada classe precisa e facilita testes. A exceção é o `TokenService`, que lê segredo e validade com `@Value` em campos |
| **DTOs com `record`** | Todos os formatos de entrada e saída (`CadastroDTO`, `LoginDTO`, `ClienteDTO`, `UploadRequest`, `TokenDTO`, `LoteDTO`...) são `record`: imutáveis, sem setters, com as validações declaradas nos próprios campos |
| **Entidade nunca sai pela API de usuários** | `UsuarioRespostaDTO.de(usuario)` copia só os campos seguros |
| **Tratamento centralizado de erros** | Um único `@RestControllerAdvice` converte exceções em respostas JSON com a chave `mensagem` |
| **Configuração fora do código** | Tudo o que muda entre ambientes vem de variáveis de ambiente (`${DB_URL}`, `${JWT_SECRET}`...) |
| **Stateless** | Sem sessão no servidor: cada requisição traz o próprio token |

---

## Mapa de classes

### Autenticação e usuários

| Classe | Pacote | Responsabilidade |
|---|---|---|
| `AuthController` | controller | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` |
| `UsuarioController` | controller | CRUD de usuários em `/api/usuarios` (DELETE só para ADMIN) |
| `UsuarioService` | service | Cadastro (e-mail único, BCrypt, primeiro usuário vira ADMIN), edição, exclusão (impede apagar o último ADMIN) |
| `AutenticacaoService` | service | Implementa `UserDetailsService`: busca o usuário pelo e-mail para o Spring conferir a senha |
| `TokenService` | service | Gera e valida o JWT |
| `SecurityFilter` | security | Lê `Authorization: Bearer`, valida o token e coloca o usuário no contexto |
| `SecurityConfig` | config | Rotas públicas e protegidas, sessão stateless, 401 sem token, BCrypt, `AuthenticationManager` |
| `CorsConfig` | config | Origens que podem chamar a API pelo navegador |
| `AdminInicial` | config | Cria um ADMIN a partir de `ADMIN_EMAIL`/`ADMIN_PASSWORD` na primeira subida |
| `Usuario`, `Perfil` | model | Tabela `usuarios`; implementa `UserDetails`; perfil vira `ROLE_USER` ou `ROLE_ADMIN` |
| `CadastroDTO`, `LoginDTO`, `AtualizarUsuarioDTO`, `TokenDTO`, `UsuarioRespostaDTO` | dto | Formatos de entrada e saída |

### Planilha e integração com o Python

| Classe | Pacote | Responsabilidade |
|---|---|---|
| `UploadController` | controller | `POST /api/upload` (envia a carteira) e `GET /api/upload` (histórico) |
| `ClienteValidacaoController` | controller | `POST /api/clientes/validar`: valida e padroniza **sem gravar** |
| `UploadService` | service | Orquestra: valida, cria o lote, chama o Python, trata as falhas, relê o lote |
| `ClienteValidacaoService` | service | Regras do lote inteiro: limite, códigos repetidos, padronização de texto |
| `EtlClient` | service | Cliente HTTP (`RestClient`) do `POST /etl` com timeout configurável |
| `TelemetriaService` | service | Registra eventos de upload |
| `UploadLote` | model | Tabela `upload_lote` e as constantes de status |
| `ClienteDTO`, `UploadRequest`, `LoteDTO` | dto | Uma linha da planilha, o corpo do upload, um lote na resposta |

### Dashboard e carteira

| Classe | Pacote | Responsabilidade |
|---|---|---|
| `DashboardController` + `PainelService` | controller / service | Último lote `PROCESSADO` + JSON de estatísticas do Python |
| `ClienteController` + `ClienteService` | controller / service | Clientes da base atual (com consultor e serviços resolvidos em 2 consultas), busca e exclusão |
| `Cliente`, `Consultor`, `Servico`, `Contrato`, `EstatisticaLote`, `Insight`, `Telemetria` | model | Tabelas preenchidas pelo Python ou pelos CRUDs auxiliares |
| `ClienteResumoDTO`, `DashboardDTO` | dto | Linha da tela de clientes; resposta do dashboard (`@JsonRawValue` repassa o JSON do Python sem remapear) |
| `ConsultorController`, `ServicoController`, `ContratoController`, `InsightController`, `TelemetriaController` | controller | CRUDs auxiliares |
| `HealthController` | controller | `GET /api/health` |

### Erros

| Classe | Pacote | Responsabilidade |
|---|---|---|
| `GlobalExceptionHandler` | exception | Converte exceções em respostas JSON padronizadas |
| `EmailJaCadastradoException` | exception | E-mail repetido → 409 |

---

## Endpoints

Todas as rotas começam com `/api`. Rotas marcadas como **Token** exigem o cabeçalho `Authorization: Bearer <token>`.

| Método | Rota | Acesso | Descrição | Sucesso |
|---|---|---|---|---|
| `GET` | `/api/health` | Público | Confere se a API está no ar | `200 {"status":"ok"}` |
| `POST` | `/api/auth/register` | Público | Cria a conta (o primeiro usuário vira ADMIN) | `201` usuário sem senha |
| `POST` | `/api/auth/login` | Público | Troca e-mail e senha por um token | `200 {token, tipo, expiraEmMinutos, usuario}` |
| `GET` | `/api/auth/me` | Token | Dados de quem está logado | `200` |
| `GET` | `/api/usuarios` | Token | Lista os usuários | `200` |
| `GET` | `/api/usuarios/{id}` | Token | Busca um usuário | `200` / `404` |
| `POST` | `/api/usuarios` | Token | Cria um usuário | `201` |
| `PUT` | `/api/usuarios/{id}` | Token | Atualiza nome, e-mail, cargo e (opcional) senha | `200` |
| `DELETE` | `/api/usuarios/{id}` | **ADMIN** | Exclui um usuário (não deixa excluir o último ADMIN) | `204` |
| `POST` | `/api/clientes/validar` | Token | Valida e padroniza uma lista de `ClienteDTO` sem gravar | `200` lista padronizada |
| `POST` | `/api/upload` | Token | Valida, cria o lote e dispara o ETL em Python | `201` lote `PROCESSADO` · `202` ainda processando |
| `GET` | `/api/upload` | Token | Últimos 20 envios | `200` |
| `GET` | `/api/dashboard` | Token | Último lote processado + estatísticas | `200 {lote, resultado}` |
| `GET` | `/api/clientes` | Token | Clientes da base atual (último lote processado) | `200` |
| `GET` | `/api/clientes/{id}` | Token | Um cliente | `200` / `404` |
| `DELETE` | `/api/clientes/{id}` | Token | Exclui um cliente (contratos saem junto) | `204` |
| `GET POST PUT DELETE` | `/api/consultores`, `/api/servicos`, `/api/contratos`, `/api/insights`, `/api/telemetrias` | Token | CRUDs auxiliares (`/{id}` para buscar, alterar e excluir) | `200` / `201` / `204` |

**Exemplo · corpo do `POST /api/upload`**

```json
{
  "arquivo": "carteira-novembro.xlsx",
  "recebidas": 33,
  "clientes": [
    {
      "codigoCliente": "PIQ001",
      "nomeCliente": "Metalúrgica Horizonte",
      "consultor": "ANA SOUZA",
      "segmento": "IND.",
      "nivelCliente": "A",
      "faturamentoAnual": 1850000,
      "servicosContratados": "Internet Dedicada;Firewall",
      "dataContratacao": "2025-01-15",
      "cidade": "Campinas",
      "uf": "SP"
    }
  ]
}
```

**Resposta `201`**

```json
{
  "id": 12,
  "arquivo": "carteira-novembro.xlsx",
  "status": "PROCESSADO",
  "mensagem": "ETL concluído: 30 clientes tratados.",
  "linhasRecebidas": 33,
  "linhasValidas": 30,
  "enviadoPor": "usuario@empresa.com",
  "enviadoEm": "2026-11-23T21:40:12"
}
```

---

## Segurança: autenticação e autorização

### Fluxo do login

```mermaid
sequenceDiagram
    participant F as FrontEnd
    participant A as AuthController
    participant M as AuthenticationManager
    participant U as AutenticacaoService
    participant T as TokenService

    F->>A: POST /api/auth/login {email, senha}
    A->>M: authenticate(email, senha)
    M->>U: loadUserByUsername(email)
    U-->>M: Usuario (com hash BCrypt)
    M->>M: BCrypt compara a senha com o hash
    alt senha correta
        A->>T: gerarToken(usuario)
        T-->>A: JWT assinado
        A-->>F: 200 {token, tipo: "Bearer", expiraEmMinutos, usuario}
    else e-mail inexistente ou senha errada
        A-->>F: 401 {"mensagem": "E-mail ou senha invalidos"}
    end
```

A mensagem de erro é **a mesma** para e-mail inexistente e para senha errada, para não revelar quais e-mails têm conta.

### Token JWT

| Item | Valor |
|---|---|
| Algoritmo | HMAC-SHA256, assinado com `JWT_SECRET` |
| Emissor (`iss`) | `planiq`, conferido na validação |
| Dono (`sub`) | e-mail do usuário |
| Claim extra | `perfil` (`USER` ou `ADMIN`), apenas informativo para o front |
| Validade | `JWT_EXPIRATION_MINUTES`, padrão **120 minutos** |

O conteúdo do token é só codificado em Base64 (qualquer um lê), por isso ele **nunca leva a senha**. O que impede falsificar um token é a assinatura: sem o segredo, a assinatura não confere e o token é recusado. Trocar o `JWT_SECRET` invalida todos os tokens emitidos.

### Requisição autenticada

O `SecurityFilter` roda antes de todo controller. Ele **não bloqueia nada**: só identifica o usuário. Quem bloqueia é o `SecurityConfig`, olhando se a rota exigia login.

```mermaid
flowchart TD
    R["Requisição"] --> H{"Tem 'Authorization: Bearer'?"}
    H -->|"não"| N["Segue sem usuário"]
    H -->|"sim"| V{"TokenService.validarToken<br/>assinatura, emissor e validade ok?"}
    V -->|"não"| N
    V -->|"sim"| B{"Usuário ainda existe no banco?"}
    B -->|"não"| N
    B -->|"sim"| OK["Usuário colocado no SecurityContext"]
    N --> SC{"SecurityConfig: rota pública?"}
    OK --> SC2{"SecurityConfig: perfil permite?"}
    SC -->|"sim"| CT["Controller"]
    SC -->|"não"| E401["401"]
    SC2 -->|"sim"| CT
    SC2 -->|"não"| E403["403"]
```

### Regras de acesso (`SecurityConfig`)

| Regra | Rotas |
|---|---|
| Sempre liberado | `OPTIONS /**` (preflight do CORS) |
| Público | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/health` |
| Somente `ADMIN` | `DELETE /api/usuarios/**` |
| Qualquer usuário logado | todo o resto |

Outras decisões:

- **CSRF desligado** e **sessão `STATELESS`**: sem cookie de sessão não há o que falsificar; a identidade viaja no token.
- **401 em vez de 403** para quem chega sem token (`HttpStatusEntryPoint`): é o 401 que o front usa para encerrar a sessão.
- **BCrypt** para as senhas; a senha precisa de 8 a 72 caracteres com letras e números (o BCrypt considera só os primeiros 72 bytes).
- **Primeiro administrador:** se `ADMIN_EMAIL` e `ADMIN_PASSWORD` estiverem definidos, o `AdminInicial` cria o ADMIN ao subir. Sem eles, o **primeiro cadastro** vira ADMIN e os seguintes entram como USER.
- **CORS:** `localhost:5173` e `127.0.0.1:5173` sempre liberados; outras origens (a Vercel) vêm de `CORS_ORIGINS`, separadas por vírgula e com suporte a curinga (`https://*.vercel.app`).

---

## Validação no servidor

A validação acontece em duas etapas, nos endpoints `POST /api/clientes/validar` e `POST /api/upload`.

### 1. Bean Validation, linha a linha (`ClienteDTO`)

| Campo | Regra | Mensagem |
|---|---|---|
| `codigoCliente` | `@NotBlank` | O codigo do cliente e obrigatorio |
| `nomeCliente` | `@NotBlank` | O nome do cliente e obrigatorio |
| `consultor` | `@NotBlank` | O consultor e obrigatorio |
| `segmento` | `@NotBlank` | O segmento e obrigatorio |
| `nivelCliente` | `@NotBlank` + `@Pattern("[ABC]")` | O nivel deve ser A, B ou C |
| `faturamentoAnual` | `@NotNull` + `@Positive` | O faturamento deve ser maior que zero |
| `servicosContratados` | `@NotBlank` | Informe os servicos contratados |
| `dataContratacao` | `@NotNull`, tipo `LocalDate` (`aaaa-mm-dd`; datas impossíveis como `2025-02-30` são recusadas na leitura do JSON) | A data de contratacao e obrigatoria |
| `cidade` | opcional | |
| `uf` | `@Pattern("^$\|^[A-Za-z]{2}$")` | A UF deve possuir duas letras |

O `UploadRequest` ainda exige `arquivo` (até 255 caracteres), `recebidas ≥ 0` e de 1 a 5000 clientes.

### 2. Regras do lote inteiro (`ClienteValidacaoService`)

O DTO enxerga uma linha por vez; o service enxerga a lista toda:

| Regra | Resultado |
|---|---|
| Lista vazia ou com mais de 5000 clientes | `400` |
| Código de cliente repetido (sem diferenciar maiúsculas) | `400` listando **todos** os códigos repetidos de uma vez |
| Código | `piq001` → `PIQ001` |
| Consultor | `ANA SOUZA` / `ana  souza` → `Ana Souza` |
| Segmento fora da lista oficial | `400` listando **todos** os segmentos desconhecidos e os códigos em que apareceram: `Segmento nao reconhecido: 'Agro' (PIQ031). Use Indústria, Comércio, Serviços, Saúde, Educação ou Tecnologia.` |
| Segmento | sem acento e sem pontuação, procura no mapa: `IND.`, `Industria`, `Industrial` → `Indústria`; `COM` → `Comércio`; `serv`, `Servico` → `Serviços`; `EDU` → `Educação`; `TI`, `tec` → `Tecnologia` (mesma lista do front e do Python) |
| Serviços | `Internet Dedicada ; Firewall;` → `Internet Dedicada;Firewall` |
| Nível e UF | maiúsculas |

Erro de validação em lista volta com o **índice** de cada item, para o front apontar a linha certa da planilha:

```json
{
  "mensagem": "Dados invalidos",
  "campo": "nivelCliente",
  "erro": "O nivel deve ser A, B ou C",
  "erros": [ { "indice": 3, "campo": "nivelCliente", "erro": "O nivel deve ser A, B ou C" } ]
}
```

---

## Integração com o Python

### Fluxo do `POST /api/upload` (`UploadService`)

1. Valida e padroniza as linhas (`ClienteValidacaoService`).
2. Cria o `upload_lote` com status `AGUARDANDO_ETL` e **confirma a gravação** antes de chamar o Python. O método propositalmente **não** é `@Transactional`: o Python lê esse lote por outra conexão, então ele precisa já existir no banco.
3. Converte cada `ClienteDTO` (camelCase) para o formato da planilha (`codigo_cliente`, `nome_cliente`...) e chama o Python.
4. Relê o lote para devolver o status que o Python deixou e registra a telemetria.

### Contrato com o Python (`EtlClient`)

```http
POST {ETL_URL}
Content-Type: application/json
X-ETL-Key: {ETL_KEY}

{ "loteId": 12, "recebidas": 33, "linhas": [ { "codigo_cliente": "PIQ001", ... } ] }
```

- O cabeçalho `X-ETL-Key` só é enviado se `ETL_KEY` estiver preenchida; ele precisa ser igual ao `ETL_API_KEY` do Python.
- Timeout de conexão de 20 s e de leitura de `ETL_TIMEOUT_SECONDS` (padrão 180 s): no plano gratuito o Python pode estar "dormindo".

### Respostas do upload

| Situação | Status | O que o usuário vê |
|---|---|---|
| Python terminou e o lote está `PROCESSADO` | `201` | Lote com a mensagem do ETL |
| Python ainda processando quando o timeout estourou | `202` | Lote com status `PROCESSANDO` |
| Corpo inválido, código repetido, lista vazia | `400` | Mensagem e campos com erro |
| Python recusou a chave (`401` do Python) | `502` | "O ETL_KEY do Java precisa ser igual ao ETL_API_KEY do Python" |
| Python respondeu erro (`422`/`500`) | `422` | Motivo devolvido pelo Python (`detail`) |
| Python desligado ou URL errada | `503` | "Não foi possível falar com o serviço de análise" |

Em todas as falhas o lote fica marcado como `ERRO` com o motivo, que aparece no histórico de envios.

---

## Tratamento centralizado de erros

O `GlobalExceptionHandler` (`@RestControllerAdvice`) garante que **todo erro volte em JSON com a chave `mensagem`**, que o front exibe direto:

| Exceção | Status | Corpo |
|---|---|---|
| `MethodArgumentNotValidException` (`@Valid` em objeto) | `400` | `{mensagem, campos: {campo: motivo}}` |
| `HandlerMethodValidationException` (`@Valid` em lista) | `400` | `{mensagem, campo, erro, erros: [{indice, campo, erro}]}` |
| `HttpMessageNotReadableException` (JSON malformado, data impossível) | `400` | `{mensagem}` |
| `EmailJaCadastradoException`, `DataIntegrityViolationException` | `409` | `{mensagem}` |
| `AuthenticationException` (login inválido) | `401` | `{"mensagem": "E-mail ou senha invalidos"}` |
| `AccessDeniedException` (perfil sem permissão) | `403` | `{mensagem}` |
| `ResponseStatusException` (lançada nos services) | o status escolhido | `{mensagem}` |

---

## Configuração

O `application.properties` não tem nenhum segredo: todos os valores vêm de variáveis de ambiente (`${VARIAVEL:padrão}`). Sem `DB_USER`, `DB_PASSWORD` ou `JWT_SECRET` a aplicação **não sobe**, de propósito.

| Variável | Obrigatória | Padrão | Descrição |
|---|---|---|---|
| `DB_URL` | não* | montada com as três abaixo | URL JDBC completa, ex.: `jdbc:postgresql://SERVIDOR:5432/planiq?sslmode=require` |
| `DB_HOST` / `DB_PORT` / `DB_NAME` | não* | `localhost` / `5432` / `planiq` | Usadas quando `DB_URL` não existe |
| `DB_SSLMODE` | não | `require` | O Neon exige conexão criptografada; num PostgreSQL local use `prefer` |
| `DB_USER` / `DB_PASSWORD` | **sim** | | Credenciais do banco |
| `JWT_SECRET` | **sim** | | Segredo do token. Gere com `openssl rand -base64 48` |
| `JWT_EXPIRATION_MINUTES` | não | `120` | Validade do token |
| `ETL_URL` | não | `http://localhost:8000/etl` | Endereço do `POST /etl` do Python |
| `ETL_KEY` | não | vazio | Igual ao `ETL_API_KEY` do Python (vazio nos dois = sem chave, só para estudo) |
| `ETL_TIMEOUT_SECONDS` | não | `180` | Quanto esperar o Python |
| `CORS_ORIGINS` | em produção | vazio | URL do front publicado, sem `/` no fim |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | não | vazio | Cria o ADMIN na primeira subida |
| `SHOW_SQL` | não | `false` | Mostra o SQL do Hibernate no log |
| `PORT` | não | `8080` | Definida automaticamente pela plataforma de deploy |

\* Informe `DB_URL` **ou** o trio `DB_HOST`/`DB_PORT`/`DB_NAME`.

**Banco Neon:** o painel mostra `postgresql://USUARIO:SENHA@HOST/BANCO?sslmode=require&channel_binding=require`. Para o Java, separe as partes: `DB_URL=jdbc:postgresql://HOST/BANCO?sslmode=require`, `DB_USER=USUARIO`, `DB_PASSWORD=SENHA` (sem `channel_binding`).

Ou, equivalente e preferível em produção, informe o trio `DB_HOST`/`DB_PORT`/`DB_NAME` em vez de `DB_URL`: são os mesmos nomes que o serviço Python lê, então um único conjunto de variáveis serve aos dois serviços.

---

## Como rodar

**Pré-requisito:** JDK 17 ou superior (`java -version`). O Maven não precisa ser instalado: o `mvnw` baixa a versão certa.

```bash
cd BackEnd

# 1. Segredos locais (o arquivo copiado está no .gitignore)
copy src\main\resources\application-local.properties.example src\main\resources\application-local.properties
#    Linux/macOS: cp src/main/resources/application-local.properties.example src/main/resources/application-local.properties
#    Preencha DB_HOST, DB_USER, DB_PASSWORD, JWT_SECRET e ETL_KEY

# 2. Suba com o perfil "local"
.\mvnw.cmd spring-boot:run "-Dspring-boot.run.profiles=local"      # Windows
./mvnw spring-boot:run -Dspring-boot.run.profiles=local            # Linux/macOS
```

Espere a linha `Started BackendApplication` e teste `http://localhost:8080/api/health`. Na primeira subida o Hibernate cria as tabelas e, se configurado, o `AdminInicial` cria o administrador.

Para o upload funcionar, o [analytics-python](../analytics-python/README.md) precisa estar rodando em `ETL_URL`.

---

## Deploy

O serviço aponta para a pasta `BackEnd/`, que é compilada pelo Maven Wrapper (`mvnw` com permissão de execução para Linux). Na plataforma de deploy são cadastradas as mesmas variáveis da tabela de [Configuração](#configuração), com `ETL_URL` apontando para o endereço do serviço Python e `CORS_ORIGINS` para o endereço do front-end publicado. A porta vem da variável `PORT` definida pela plataforma.

Gerar o `.jar` manualmente:

```bash
.\mvnw.cmd clean package -DskipTests          # gera target/Backend-0.0.1-SNAPSHOT.jar
java -jar target/Backend-0.0.1-SNAPSHOT.jar
```

---

## Testando com curl

```bash
API=http://localhost:8080/api

# Cadastro e login
curl -X POST $API/auth/register -H "Content-Type: application/json" \
     -d '{"nome":"Ana Souza","email":"ana@planiq.com","senha":"senha1234"}'

TOKEN=$(curl -s -X POST $API/auth/login -H "Content-Type: application/json" \
     -d '{"email":"ana@planiq.com","senha":"senha1234"}' | python -c "import sys,json;print(json.load(sys.stdin)['token'])")

# Sem token: 401
curl -i $API/dashboard

# Com token
curl $API/auth/me -H "Authorization: Bearer $TOKEN"
curl $API/dashboard -H "Authorization: Bearer $TOKEN"

# Validação no servidor sem gravar: nível "D" volta 400 com o índice da linha
curl -X POST $API/clientes/validar -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '[{"codigoCliente":"X1","nomeCliente":"Teste","consultor":"ana","segmento":"IND.","nivelCliente":"D","faturamentoAnual":100,"servicosContratados":"Backup","dataContratacao":"2025-01-15"}]'
```

[← Voltar ao README geral](../README.md)
