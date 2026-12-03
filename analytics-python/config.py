"""Configuração de conexão com o banco. Lê as variáveis do arquivo .env (pasta analytics-python)."""
import os                                                      # import: os = lê variáveis de ambiente
import socket                                                  # import: socket = descobre o IP do servidor
from pathlib import Path                                       # import: Path = trabalha com caminhos de arquivos

from dotenv import load_dotenv                                 # import: load_dotenv lê o arquivo .env
from sqlalchemy.engine import URL                              # import: URL monta o endereço do banco

load_dotenv(Path(__file__).resolve().parent / ".env")   # lê o arquivo .env que está na pasta analytics-python


def _endereco_ipv4(host: str):
    """Descobre o IPv4 do servidor, ou None se ele só tiver IPv6.

    Existe por causa de um detalhe do Render: a rede de saída dele não tem
    IPv6. O host do Neon responde nos dois protocolos, e o psycopg escolhe o
    IPv6 primeiro - aí a conexão morre com "Network is unreachable". O Java nao
    sofre disso porque a JVM prefere IPv4 por conta própria, e por isso a API
    conecta e só o ETL falha.

    AF_INET filtra a busca: devolve apenas endereços IPv4.
    """
    try:
        enderecos = socket.getaddrinfo(host, None, socket.AF_INET)
    except socket.gaierror:
        return None                                            # host só tem IPv6 (ou DNS falhou)

    return enderecos[0][4][0] if enderecos else None


def _endpoint_do_neon(host: str):
    """Tira o ID do endpoint do host do Neon, ou None se não parecer Neon.

    "ep-cool-darkness-12345678.us-east-1.aws.neon.tech" -> "ep-cool-darkness-12345678"
    O host "-pooler" aponta para o MESMO endpoint, então o sufixo sai fora.
    """
    primeira = host.split(".")[0]                              # só o começo do host

    if not primeira.startswith("ep-"):                         # não é host do Neon
        return None

    if primeira.endswith("-pooler"):
        primeira = primeira[:-len("-pooler")]                  # tira o sufixo

    return primeira


def database_url() -> URL:                                     # função: devolve o endereço de conexão com o banco
    """Monta o endereço do banco com as variáveis DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD e DB_SSLMODE.

    No Neon use DB_SSLMODE=require (ele recusa conexao sem TLS).
    """
    host = os.getenv("DB_HOST") or "localhost"                 # servidor (no Neon termina com .aws.neon.tech)
    parametros = {"sslmode": (os.getenv("DB_SSLMODE") or "prefer")}  # sslmode=require: conexão criptografada (o Neon exige)

    # Força o IPv4 quando ele existe (ver _endereco_ipv4). "hostaddr" diz em
    # qual IP conectar; "host" continua valendo para conferir o certificado.
    ipv4 = _endereco_ipv4(host)
    if ipv4:
        parametros["hostaddr"] = ipv4

        # E aqui está a parte que não é óbvia: com "hostaddr" preenchido, o
        # libpq passa a montar o SNI a partir do IP, e a RFC 6066 proíbe IP no
        # SNI - resultado, ele não manda SNI nenhum. O Neon usa justamente o
        # SNI para saber de qual projeto é a conexão, e sem essa informação ele
        # recusa dizendo "password authentication failed for user ...", como se
        # a senha estivesse errada. O erro engana: a senha está certa.
        #
        # "options=endpoint=<id>" é a saída documentada pelo Neon para cliente
        # sem SNI: diz o endpoint pelo próprio protocolo do Postgres. O Java não
        # precisa disso porque o pgjdbc não usa hostaddr e manda o SNI pelo nome.
        endpoint = _endpoint_do_neon(host)
        if endpoint:
            parametros["options"] = "endpoint=" + endpoint

    return URL.create(                                         # monta o endereço do PostgreSQL
        "postgresql+psycopg",                                  # driver: psycopg (conversa com o PostgreSQL)
        username=(os.getenv("DB_USER") or "planiq"),                  # usuário (do .env)
        password=(os.getenv("DB_PASSWORD") or "planiq123"),           # senha (do .env)
        host=host,
        port=int((os.getenv("DB_PORT") or "5432")),                # porta padrão do PostgreSQL
        database=(os.getenv("DB_NAME") or "planiq"),          # nome do banco
        query=parametros,
    )                                                          # fecha o bloco
