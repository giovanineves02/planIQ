"""Testa a conexão com o PostgreSQL (Neon): python testar_conexao.py"""
from sqlalchemy import text  # import: text escreve SQL

from banco import criar_engine  # import: abre a conexão (usa o .env)

try:  # tenta conectar
    with criar_engine().connect() as conexao:  # abre a conexão com o banco
        versao = conexao.execute(text("SELECT version()")).scalar()  # pergunta a versão do PostgreSQL
        print("Conectou!", versao)  # deu certo: mostra a versão
        try:  # tenta contar os lotes
            lotes = conexao.execute(text("SELECT COUNT(*) FROM upload_lote")).scalar()  # conta quantos lotes existem
            print("Lotes no banco:", lotes)  # mostra quantos lotes já foram enviados
        except Exception:  # a tabela ainda não existe
            print("As tabelas ainda não foram criadas. Rode o backend uma vez (mvn spring-boot:run) e teste de novo.")  # explica o que fazer
except Exception as erro:  # se não conectou:
    print("Não conectou. Confira o .env: host, usuário, senha e DB_SSLMODE=require (o Neon exige TLS).")  # dica de onde olhar
    print("Detalhe:", str(erro).splitlines()[0])  # mostra só a primeira linha do erro
