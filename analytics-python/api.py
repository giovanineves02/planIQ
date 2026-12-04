# ============================================================================
# api.py — a "porta de entrada" do Python: transforma o ETL numa API (FastAPI).
# O Spring chama POST /etl mandando o JSON do lote; o Python limpa, calcula e grava no banco.
# Como ligar:  uvicorn api:app --port 8000   (documentação automática em http://localhost:8000/docs)
#
# Obs: FastAPI e Pydantic não são das aulas de Ciência de Dados. Eles só existem aqui
# p/ o Spring conseguir conversar com o Python pela internet.
# ============================================================================

# Carregamento das bibliotecas
import os                                           # lê a variável ETL_API_KEY
import traceback                                    # mostra o erro completo no log

from fastapi import FastAPI, Header, HTTPException  # cria a API e devolve erros HTTP
from pydantic import BaseModel                      # descreve o formato do JSON que chega

import config                                       # carrega o .env (senha do banco, chave)
import banco                                        # conexão com o banco
from limpeza import tratar
from analise import calcular
from main import processar_lote

app = FastAPI(title="PlanIQ — ETL em Python")
conexao = None                                      # conexão com o banco (criada no 1o uso)


class Pedido(BaseModel):
    # Formato do JSON que o Spring manda
    loteId: int                                     # id do lote no banco
    recebidas: int                                  # total de linhas que chegaram ao backend
    linhas: list[dict]                              # as linhas válidas (lista de dicionários)


def pegar_conexao():
    # Abre a conexão com o banco só uma vez e reaproveita depois
    global conexao                                  # usa a variável de fora da função
    if conexao is None:
        conexao = banco.criar_engine()
    return conexao


@app.get("/saude")                                  # GET /saude: confere se a API está ligada
def saude():
    # Atenção: isto NÃO testa o banco - responde ok com o Postgres fora do ar.
    # É o healthCheckPath do Render, e ele precisa de uma resposta rápida.
    # Para conferir o banco use /saude/banco.
    return {"status": "ok"}


@app.get("/saude/banco")                            # GET /saude/banco: testa a conexão
def saude_do_banco(x_etl_key: str | None = Header(default=None),
                   chave: str | None = None):
    """Diz se o ETL consegue falar com o Postgres, sem precisar subir planilha.

    Existe porque /saude responde ok mesmo com o banco inacessível: o upload era
    o único jeito de descobrir que a conexão falhava, e cada tentativa custava um
    lote em ERRO. Pede a mesma chave do /etl para não publicar detalhe de
    infraestrutura (host, usuário) para quem passar na URL.

    A chave vale no header X-ETL-Key ou na própria URL (?chave=...), porque o
    navegador não manda header: abrir o link é mais prático que montar um curl.
    Pela URL ela fica no histórico do navegador e no log do Render - serve para
    conferir a conexão, não para virar o jeito normal de chamar a API.
    """
    esperada = os.getenv("ETL_API_KEY", "").strip()
    if esperada != "" and x_etl_key != esperada and chave != esperada:
        raise HTTPException(status_code=401, detail="Chave do ETL inválida.")

    from sqlalchemy import text                      # só aqui: o resto do arquivo não usa SQL

    try:
        with pegar_conexao().connect() as conn:
            versao = conn.execute(text("SELECT version()")).scalar()
            lotes = conn.execute(text("SELECT COUNT(*) FROM upload_lote")).scalar()
        return {"status": "ok", "postgres": str(versao)[0:60], "lotes": lotes}
    except Exception as erro:
        traceback.print_exc()
        # Devolve 200 com status "erro": o objetivo é LER a mensagem, e um 500
        # faria o curl do Nicolas mostrar só o código, sem o motivo.
        return {"status": "erro",
                "detalhe": str(erro).splitlines()[0][0:300],
                "configuracao": _conferencia_das_variaveis()}


def _conferencia_das_variaveis():
    """Descreve as DB_* SEM revelar a senha, p/ comparar os dois serviços.

    Quando o Neon responde "password authentication failed", o erro não diz se a
    senha está errada, truncada ou com espaço sobrando. Como cada serviço do
    Render recebe os segredos à mão (no render.yaml todo segredo é sync: false),
    o planiq-api e o planiq-etl podem ter valores diferentes - e aí o Java
    conecta e só o ETL falha, que é exatamente o sintoma.

    Em vez da senha vão o tamanho dela e um resumo curto (sha256 cortado): dá
    para comparar com a senha do painel do Neon sem que ela apareça na resposta.
    """
    import hashlib

    senha = os.getenv("DB_PASSWORD") or ""
    usuario = os.getenv("DB_USER") or ""

    resumo = hashlib.sha256(senha.encode()).hexdigest()[0:8] if senha else "(vazia)"

    return {
        "DB_HOST": os.getenv("DB_HOST") or "(vazio)",
        "DB_NAME": os.getenv("DB_NAME") or "(vazio)",
        "DB_USER": usuario,
        "DB_SSLMODE": os.getenv("DB_SSLMODE") or "(vazio)",
        "senha_tamanho": len(senha),
        "senha_resumo": resumo,
        # Os dois erros mais comuns ao colar no painel: espaço invisível nas
        # bordas e colar a connection string inteira no lugar da senha.
        "senha_tem_espaco_nas_bordas": senha != senha.strip(),
        "senha_parece_url": senha.startswith("postgres"),
        "usuario_tem_espaco_nas_bordas": usuario != usuario.strip(),
    }


@app.post("/etl")                                   # POST /etl: processa o lote e grava no banco
def etl(pedido: Pedido, x_etl_key: str | None = Header(default=None)):
    chave = os.getenv("ETL_API_KEY", "").strip()    # chave combinada com o Spring
    if chave != "" and x_etl_key != chave:
        raise HTTPException(status_code=401, detail="Chave do ETL inválida.")
    if len(pedido.linhas) == 0:
        raise HTTPException(status_code=422, detail="Nenhuma linha válida foi enviada.")
    try:
        ok = processar_lote(pegar_conexao(), pedido.loteId, pedido.linhas, pedido.recebidas)
    except Exception as erro:                       # ex.: não conectou no banco
        traceback.print_exc()
        raise HTTPException(status_code=500, detail="Erro no ETL: " + str(erro).splitlines()[0][0:300])
    if not ok:
        raise HTTPException(status_code=500,
                            detail="Lote " + str(pedido.loteId) + " não encontrado ou já processado "
                                   "(o Python e o Java estão no mesmo banco?).")
    return {"ok": True, "loteId": pedido.loteId}


@app.post("/testar")                                # POST /testar: calcula sem gravar nada no banco
def testar(linhas: list[dict]):
    res = tratar(linhas)
    return calcular(res, len(linhas))
