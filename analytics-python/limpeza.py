# ============================================================================
# limpeza.py — etapa de TRANSFORMAÇÃO: limpa e padroniza as linhas da planilha.
# Entrada: lista de dicionários (cada dicionário é uma linha da planilha).
# Saída: um DICT com a tabela limpa no formato "dicionário de listas"
#        (igual ao tabela_seguros do exemplo_dict.py da aula).
# ============================================================================

# Carregamento das bibliotecas
import numpy as np                  # Numérica (uso o np.isnan p/ achar célula vazia)
from datetime import date           # date: tipo "data" do Python

# Entrada de dados (tabelas fixas usadas na padronização)
COLUNAS = ["codigo_cliente", "nome_cliente", "consultor", "segmento",
           "nivel_cliente", "faturamento_anual", "servicos_contratados",
           "data_contratacao", "cidade", "uf"]      # as 10 colunas da planilha
# Só o código é obrigatório: é a chave que identifica o cliente. Todo o resto
# pode faltar - a linha entra com o campo vazio e o que faltou vai no relatório
# de ajustes. Antes as 8 primeiras colunas eram obrigatórias e a linha era
# recusada sem nenhuma delas, o que recusava justamente a planilha preenchida à
# mão que o PlanIQ existe para tratar.
OBRIGATORIA = "codigo_cliente"

# Dicionário: jeito que a pessoa escreveu (simplificado) -> nome oficial
# É a MESMA lista do uploadStore.js (front) e do ClienteValidacaoService (Java):
# mudou aqui, mude nos outros dois.
SEGMENTOS = {"ind": "Indústria", "industria": "Indústria", "industrial": "Indústria",
             "com": "Comércio", "comercio": "Comércio",
             "serv": "Serviços", "servico": "Serviços", "servicos": "Serviços",
             "saude": "Saúde",
             "edu": "Educação", "educacao": "Educação",
             "tec": "Tecnologia", "ti": "Tecnologia", "tecnologia": "Tecnologia"}

SERVICOS = {"internet dedicada": "Internet Dedicada",
            "link empresarial": "Link Empresarial",
            "firewall": "Firewall",
            "backup": "Backup",
            "mpls": "MPLS",
            "cloud": "Cloud"}

NIVEIS = ["A", "B", "C"]                            # níveis aceitos
PARTICULAS = ["de", "da", "do", "das", "dos", "e"]  # ficam minúsculas no nome ("Maria da Silva")
ACENTOS = {"á": "a", "à": "a", "ã": "a", "â": "a", "é": "e", "ê": "e",
           "í": "i", "ó": "o", "ô": "o", "õ": "o", "ú": "u", "ç": "c"}   # letra c/ acento -> sem acento


# ---------------------------------------------------------------- funções de apoio
def vazio(valor):
    # Diz se a célula está vazia: None, NaN (vazio do pandas) ou texto só c/ espaços
    if valor is None:
        return True
    if isinstance(valor, float) and np.isnan(valor):   # isinstance = "é do tipo float?"
        return True
    if isinstance(valor, str) and valor.strip() == "":
        return True
    return False


def limpar_texto(valor):
    # "  ana   souza " -> "ana souza" (tira espaços das pontas e repetidos)
    if vazio(valor):
        return None
    palavras = str(valor).split()   # split() sem nada separa em qualquer espaço
    return " ".join(palavras)       # junta de novo com 1 espaço só


def simplificar(texto):
    # "IND." -> "ind" | "Comércio" -> "comercio" (p/ procurar nos dicionários)
    texto = texto.lower()                   # tudo minúsculo
    for letra in ACENTOS:                   # troca cada letra acentuada
        texto = texto.replace(letra, ACENTOS[letra])
    novo = ""
    for letra in texto:                     # pontuação vira espaço
        if letra.isalnum():                 # isalnum = é letra ou número?
            novo = novo + letra
        else:
            novo = novo + " "
    return " ".join(novo.split())           # tira espaços sobrando


def titulo(texto):
    # "CARLOS DA SILVA" -> "Carlos da Silva"
    if texto is None:
        return None
    palavras = texto.lower().split(" ")
    resultado = []
    for i in range(len(palavras)):
        palavra = palavras[i]
        if i > 0 and palavra in PARTICULAS:     # "da", "de"... no meio ficam minúsculas
            resultado.append(palavra)
        else:
            resultado.append(palavra.capitalize())  # 1a letra maiúscula
    return " ".join(resultado)


def padronizar_servicos(texto):
    # "backup; Firewall;;backup" -> ["Backup", "Firewall"]
    if texto is None:
        return []
    lista = []
    for parte in texto.split(";"):          # separa pelo ;
        parte = limpar_texto(parte)
        if parte is None:                   # pedaço vazio: pula
            continue
        chave = simplificar(parte)
        if chave in SERVICOS:
            nome = SERVICOS[chave]          # nome oficial
        else:
            nome = titulo(parte)            # não conheço: só arrumo as maiúsculas
        if nome not in lista:               # não deixa repetir
            lista.append(nome)
    return lista


def nome_da_coluna(nome):
    # O JSON do backend vem em camelCase: "codigoCliente" -> "codigo_cliente"
    novo = ""
    for letra in str(nome):
        if letra.isupper():                 # letra maiúscula vira "_" + minúscula
            novo = novo + "_" + letra.lower()
        else:
            novo = novo + letra
    return novo


def converter_numero(valor):
    # Aceita 1850000 | "1850000.50" | "940.000" | "1.850.000,50" | "R$ 1.850.000,50"
    if vazio(valor):
        return None
    if isinstance(valor, (int, float)):     # já é número
        return float(valor)
    texto = str(valor).replace("R$", "").replace(" ", "")
    for letra in texto:                     # só pode ter dígito, ponto, vírgula e "-"
        if letra not in "0123456789.,-":
            return None
    if ("." in texto) and ("," in texto):
        # Tem os dois: o que vem por último é o separador decimal
        if texto.rfind(",") > texto.rfind("."):     # rfind = posição da última ocorrência
            texto = texto.replace(".", "").replace(",", ".")    # 1.850.000,50 (Brasil)
        else:
            texto = texto.replace(",", "")                      # 1,850,000.50 (EUA)
    elif "," in texto:
        if texto.count(",") > 1:
            texto = texto.replace(",", "")      # 1,850,000 -> vírgulas de milhar
        else:
            texto = texto.replace(",", ".")     # 1850,50 -> vírgula decimal
    elif "." in texto:
        # "940.000" e "1.850.000" são milhar (grupos de 3 dígitos depois do ponto)
        partes = texto.replace("-", "").split(".")
        milhar = 1 <= len(partes[0]) <= 3
        for parte in partes[1:]:
            if len(parte) != 3:
                milhar = False
        if milhar:
            texto = texto.replace(".", "")
    try:
        return float(texto)
    except ValueError:                      # não deu p/ converter
        return None


def converter_data(valor):
    # Aceita "2025-01-15" (pode ter hora depois) e "15/01/2025". Data inválida -> None
    if vazio(valor):
        return None
    texto = str(valor).strip()
    try:
        if "-" in texto:
            partes = texto[0:10].split("-")         # aaaa-mm-dd
            ano, mes, dia = partes[0], partes[1], partes[2]
        else:
            partes = texto.split("/")               # dd/mm/aaaa
            dia, mes, ano = partes[0], partes[1], partes[2]
        if len(partes) != 3:
            return None
        return date(int(ano), int(mes), int(dia))   # 31/02 dá ValueError
    except (ValueError, IndexError):
        return None


# ---------------------------------------------------------------- função principal
def tratar(linhas):
    # Cria a tabela DICT zerada p/ guardar os dados tratados (igual tabela_limpa da aula)
    tabela = {"linha": [], "codigo_cliente": [], "nome_cliente": [], "consultor": [],
              "segmento": [], "segmento_original": [], "nivel_cliente": [],
              "faturamento_anual": [], "servicos": [], "qtd_servicos": [],
              "data_contratacao": [], "mes": [], "cidade": [], "uf": []}
    rejeitadas = []                         # linhas recusadas (c/ o motivo)
    ajustes = []                            # linhas aceitas, mas c/ campo vazio/arrumado
    padronizacoes = {"segmento": 0, "consultor": 0, "nivel_cliente": 0}   # contadores
    segmentos_originais = []                # "como estava escrito" -> "como ficou"
    codigos_vistos = []                     # p/ achar código repetido

    # Processamento dos dados: olha linha por linha
    for i in range(len(linhas)):
        # Passo 1: nomes das colunas em snake_case
        bruto = {}
        for chave in linhas[i]:
            bruto[nome_da_coluna(chave)] = linhas[i][chave]
        numero_linha = bruto.get("linha", i + 2)    # linha 1 da planilha = cabeçalho

        # Passo 2: limpeza (tira espaços)
        codigo = limpar_texto(bruto.get("codigo_cliente"))
        nome = limpar_texto(bruto.get("nome_cliente"))
        consultor = limpar_texto(bruto.get("consultor"))
        segmento_original = limpar_texto(bruto.get("segmento"))
        nivel = limpar_texto(bruto.get("nivel_cliente"))
        cidade = limpar_texto(bruto.get("cidade"))
        uf = limpar_texto(bruto.get("uf"))

        # Passo 3: padronização
        if codigo is not None:
            codigo = codigo.upper()
        consultor = titulo(consultor)
        if nivel is not None:
            nivel = nivel.upper()
        if uf is not None:
            if len(uf) == 2 and uf.isalpha():
                uf = uf.upper()
            else:
                uf = None                   # UF inválida (é opcional, não recusa a linha)

        segmento = None
        segmento_reconhecido = False
        if segmento_original is not None:
            chave = simplificar(segmento_original)
            if chave in SEGMENTOS:
                segmento = SEGMENTOS[chave]
                segmento_reconhecido = True
            else:
                segmento = titulo(segmento_original)

        servicos = padronizar_servicos(limpar_texto(bruto.get("servicos_contratados")))

        # Passo 4: conversão de tipos
        faturamento = converter_numero(bruto.get("faturamento_anual"))
        data = converter_data(bruto.get("data_contratacao"))

        # Conta quantos valores a padronização mudou (relatório de qualidade)
        pares = [["segmento", bruto.get("segmento"), segmento],
                 ["consultor", bruto.get("consultor"), consultor],
                 ["nivel_cliente", bruto.get("nivel_cliente"), nivel]]
        for coluna, antes, depois in pares:
            if depois is None:
                depois = ""
            if not vazio(antes) and str(antes) != str(depois):
                padronizacoes[coluna] = padronizacoes[coluna] + 1

        # Passo 5: nível fora de A/B/C não recusa mais a linha - entra vazio
        # ("não classificado"). O "D" da amostra é disso que se trata: inventar
        # uma letra falsearia a análise por carteira, e perder o cliente por
        # causa de uma letra errada é pior ainda.
        if nivel is not None and nivel not in NIVEIS:
            nivel_original = nivel
            nivel = None
        else:
            nivel_original = None

        # Faturamento negativo não serve p/ analisar retorno: vira vazio
        if faturamento is not None and faturamento < 0:
            faturamento_negativo = faturamento
            faturamento = None
        else:
            faturamento_negativo = None

        # Passo 6: recusa só o que não dá p/ gravar.
        #
        # Antes esta etapa recusava a linha por QUALQUER campo obrigatório
        # vazio, por segmento fora de uma lista de seis nomes e por nível fora
        # de A/B/C. Mas o PlanIQ existe p/ tratar a planilha preenchida à mão:
        # recusá-la por erro de digitação devolve à pessoa o problema que o
        # sistema deveria resolver. Agora sobra o que impede a gravação:
        #   - sem código: é a chave que identifica o cliente;
        #   - código repetido: a 2a ocorrência inflaria o faturamento total.
        motivos = []
        if codigo is None:
            motivos.append("codigo_cliente: vazio (é a chave do cliente)")
        elif codigo in codigos_vistos:
            motivos.append("codigo_cliente: duplicado")
        else:
            codigos_vistos.append(codigo)

        if len(motivos) > 0:
            # Aqui temos uma linha recusada !!!
            rejeitadas.append({"linha": numero_linha, "codigo_cliente": codigo,
                               "nome_cliente": nome, "motivo": " | ".join(motivos)})
        else:
            # Aqui temos uma linha OK !!! Adiciona no DICT
            # A coluna nome é NOT NULL no banco: sem nome, o código faz as
            # vezes dele (não inventa dado, só reusa a chave)
            if nome is None:
                nome = codigo

            # Anota o que foi ajustado, p/ a tela dizer o que olhar na planilha
            ajustes_da_linha = []
            if consultor is None:
                ajustes_da_linha.append("consultor vazio")
            if segmento is None:
                ajustes_da_linha.append("segmento vazio")
            elif not segmento_reconhecido:
                ajustes_da_linha.append("segmento '" + str(segmento_original) + "' é novo na base")
            if nivel_original is not None:
                ajustes_da_linha.append("nível '" + nivel_original + "' fora de A/B/C")
            elif nivel is None:
                ajustes_da_linha.append("nível vazio")
            if faturamento_negativo is not None:
                ajustes_da_linha.append("faturamento negativo")
            elif faturamento is None:
                ajustes_da_linha.append("faturamento vazio ou não numérico")
            if len(servicos) == 0:
                ajustes_da_linha.append("sem serviços contratados")
            if data is None:
                ajustes_da_linha.append("data de contratação vazia ou inválida")

            if len(ajustes_da_linha) > 0:
                ajustes.append({"linha": numero_linha, "codigo_cliente": codigo,
                                "nome_cliente": nome, "ajuste": " | ".join(ajustes_da_linha)})

            tabela["linha"].append(numero_linha)
            tabela["codigo_cliente"].append(codigo)
            tabela["nome_cliente"].append(nome)
            tabela["consultor"].append(consultor)
            tabela["segmento"].append(segmento)
            tabela["segmento_original"].append(segmento_original)
            tabela["nivel_cliente"].append(nivel)
            tabela["faturamento_anual"].append(faturamento)
            tabela["servicos"].append(servicos)
            tabela["qtd_servicos"].append(len(servicos))
            tabela["data_contratacao"].append(data)
            # str(None)[0:7] daria "None": mês só existe se a data existe
            tabela["mes"].append(str(data)[0:7] if data is not None else None)
            tabela["cidade"].append(cidade)
            tabela["uf"].append(uf)

            # Conta "como estava escrito" -> "como ficou"
            achou = False
            for item in segmentos_originais:
                if item["original"] == segmento_original and item["padronizado"] == segmento:
                    item["ocorrencias"] = item["ocorrencias"] + 1
                    achou = True
            if not achou:
                segmentos_originais.append({"original": segmento_original,
                                            "padronizado": segmento, "ocorrencias": 1})

    segmentos_originais.sort(key=ordem_segmento)    # ordena por segmento e depois + ocorrências

    # Apresentação dos resultados (devolve tudo num DICT)
    return {"tratado": tabela,                      # TUDO que vai p/ o banco
            "analisavel": so_analisaveis(tabela),   # só o que entra nas estatísticas
            "rejeitadas": rejeitadas,
            "ajustes": ajustes,
            "padronizacoes": padronizacoes,
            "segmentos_originais": segmentos_originais,
            "avisos": []}


# Rótulos p/ a análise. No banco o campo fica NULL (a coluna nivel tem só 1
# caractere, "Não classificado" não caberia); aqui o texto entra no lugar do
# None para o dashboard mostrar o grupo em vez de esconder o cliente.
SEM_SEGMENTO = "Não informado"
SEM_NIVEL = "Não classificado"
SEM_CONSULTOR = "Não informado"


def so_analisaveis(tabela):
    """Sub-tabela com as linhas que dão p/ calcular estatística.

    Agora que a linha incompleta é gravada em vez de recusada, a tabela do banco
    tem None em faturamento, segmento, nível e consultor. As contas de analise.py
    (sum, np.std, np.unique, moda) não funcionam com None misturado a número ou
    texto - `sum([None, 1.0])` levanta TypeError e o ETL devolveria 500.

    Então o corte é por faturamento: sem o valor não há média, mediana, boxplot
    nem intervalo de confiança - é o número de que todo o resto depende. Os
    campos de texto não excluem ninguém, só recebem um rótulo.

    O cliente sem faturamento continua no banco e aparece na listagem; ele só
    não entra nas médias, o que é o certo - entrar como zero puxaria a média
    para baixo e responderia errado a pergunta do projeto ("qual segmento traz
    mais retorno?").
    """
    saida = {}
    for coluna in tabela:
        saida[coluna] = []

    for i in range(len(tabela["codigo_cliente"])):
        if tabela["faturamento_anual"][i] is None:
            continue

        for coluna in tabela:
            valor = tabela[coluna][i]
            if valor is None:
                if coluna == "segmento":
                    valor = SEM_SEGMENTO
                elif coluna == "nivel_cliente":
                    valor = SEM_NIVEL
                elif coluna == "consultor":
                    valor = SEM_CONSULTOR
            saida[coluna].append(valor)

    return saida


def ordem_segmento(item):
    # Critério de ordenação: nome do segmento (A-Z) e, no empate, mais ocorrências primeiro
    # str(... or "") porque segmento vazio agora é None, e None não compara c/ texto
    return (str(item["padronizado"] or ""), -item["ocorrencias"])
