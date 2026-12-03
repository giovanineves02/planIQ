package com.example.Backend.service;

import com.example.Backend.dto.ClienteDTO;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Padroniza o lote antes do ETL: limpa texto, unifica sinonimos de segmento e
 * tira codigo repetido (POST /api/clientes/validar e POST /api/upload).
 *
 * O DTO enxerga uma linha por vez; este service enxerga o lote inteiro, entao
 * e aqui que se descobre codigo repetido.
 *
 * Por que ele quase nao recusa mais nada
 * --------------------------------------
 * Antes este service lancava 400 e derrubava o lote INTEIRO quando achava um
 * codigo repetido ou um segmento fora de uma lista de seis nomes. Na pratica
 * isso recusava a planilha de verdade: a amostra do projeto tem "Agro", que e
 * um segmento legitimo e so faltava na lista.
 *
 * O PlanIQ existe para tratar a planilha preenchida a mao, entao recusar a
 * planilha por erro de digitacao devolve a pessoa o problema que o sistema
 * deveria resolver. Agora o lote segue para o Python (limpeza.py), que trata o
 * que da, deixa vazio o que nao da e monta o relatorio de qualidade do lote.
 *
 * Nada e gravado no banco nesta etapa: entra a lista, sai a lista preparada.
 */
@Service
public class ClienteValidacaoService {

    private static final int LIMITE_DO_LOTE = 5000;

    /**
     * Variacoes que aparecem na planilha -> nome unico. A chave ja esta sem
     * acento, sem ponto e minuscula (ver chave()), entao "IND.", "Industria"
     * e "INDÚSTRIA" caem todos em "ind" / "industria".
     *
     * ATENCAO: esta NAO e uma lista de segmentos permitidos, e so um mapa de
     * sinonimos. Segmento que nao esta aqui e aceito, apenas com a escrita
     * arrumada ("agro" -> "Agro").
     *
     * E a MESMA lista do SEGMENTOS do analytics-python/limpeza.py e do
     * FrontEnd/src/store/uploadStore.js. Mudou aqui, mude nos outros dois.
     */
    private static final Map<String, String> SEGMENTOS = Map.ofEntries(
            Map.entry("ind", "Indústria"),
            Map.entry("industria", "Indústria"),
            Map.entry("industrial", "Indústria"),
            Map.entry("com", "Comércio"),
            Map.entry("comercio", "Comércio"),
            Map.entry("serv", "Serviços"),
            Map.entry("servico", "Serviços"),
            Map.entry("servicos", "Serviços"),
            Map.entry("saude", "Saúde"),
            Map.entry("edu", "Educação"),
            Map.entry("educacao", "Educação"),
            Map.entry("tec", "Tecnologia"),
            Map.entry("ti", "Tecnologia"),
            Map.entry("tecnologia", "Tecnologia"));

    /** Particulas que ficam minusculas no meio do nome ("Maria da Silva"). */
    private static final Set<String> PARTICULAS = Set.of("de", "da", "do", "das", "dos", "e");

    public List<ClienteDTO> validarEPreparar(List<ClienteDTO> clientes) {
        if (clientes.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Envie ao menos um cliente.");
        }
        if (clientes.size() > LIMITE_DO_LOTE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Envie no maximo " + LIMITE_DO_LOTE + " clientes por requisicao.");
        }

        // Codigo repetido nao recusa mais o lote: fica a primeira ocorrencia e
        // as seguintes saem fora. Gravar as duas inflaria o faturamento do
        // dashboard, que e exatamente a pergunta que o sistema responde.
        Set<String> vistos = new HashSet<>();
        List<ClienteDTO> preparados = new ArrayList<>(clientes.size());

        for (ClienteDTO cliente : clientes) {
            String codigo = texto(cliente.codigoCliente()).toUpperCase(Locale.ROOT);

            if (codigo.isEmpty() || !vistos.add(codigo)) {
                continue;
            }

            preparados.add(padronizar(cliente, codigo));
        }

        if (preparados.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Nenhuma linha tem codigo do cliente, que e o campo usado para identificar o registro.");
        }

        return preparados;
    }

    /** Devolve um DTO novo (record e imutavel) com o texto ja limpo. */
    private ClienteDTO padronizar(ClienteDTO c, String codigo) {
        String nome = limpar(c.nomeCliente());

        return new ClienteDTO(
                codigo,
                // A coluna nome e NOT NULL no banco: sem nome, o codigo faz as
                // vezes dele. Nao inventamos dado, so reusamos a chave.
                nome.isEmpty() ? codigo : nome,
                formatarNome(c.consultor()),
                padronizarSegmento(c.segmento()),
                padronizarNivel(c.nivelCliente()),
                padronizarFaturamento(c.faturamentoAnual()),
                padronizarServicos(c.servicosContratados()),
                c.dataContratacao(),
                limpar(c.cidade()),
                padronizarUf(c.uf()));
    }

    /** Sinonimo conhecido ou, para segmento novo, a escrita arrumada. */
    private String padronizarSegmento(String segmento) {
        String limpo = limpar(segmento);
        if (limpo.isEmpty()) return "";

        String conhecido = SEGMENTOS.get(chave(limpo));
        return conhecido != null ? conhecido : formatarNome(limpo);
    }

    /**
     * A, B ou C - ou vazio. Nivel fora disso (o "D" da amostra) entra como nao
     * classificado: a linha vale pelo faturamento e pelo segmento mesmo sem o
     * nivel, e inventar uma letra falsearia a analise por carteira.
     */
    private String padronizarNivel(String nivel) {
        String limpo = limpar(nivel).toUpperCase(Locale.ROOT);
        return limpo.matches("[ABC]") ? limpo : "";
    }

    /** Negativo nao serve para analise de retorno; vira vazio, nao erro. */
    private Double padronizarFaturamento(Double faturamento) {
        if (faturamento == null || faturamento < 0 || faturamento.isNaN() || faturamento.isInfinite()) {
            return null;
        }
        return faturamento;
    }

    /** "ANA SOUZA" e "ana  souza" viram "Ana Souza". */
    private String formatarNome(String nome) {
        String limpo = limpar(nome);
        if (limpo.isEmpty()) return "";

        String[] partes = limpo.toLowerCase(Locale.ROOT).split(" ");
        StringBuilder saida = new StringBuilder();

        for (String parte : partes) {
            if (parte.isEmpty()) continue;

            // saida.length() em vez do indice do laco: se a primeira parte
            // viesse vazia, usar o indice deixaria um espaco na frente do nome.
            boolean primeira = saida.length() == 0;
            if (!primeira) saida.append(" ");

            // "da", "de"... no meio do nome ficam minusculas.
            saida.append(!primeira && PARTICULAS.contains(parte)
                    ? parte
                    : parte.substring(0, 1).toUpperCase(Locale.ROOT) + parte.substring(1));
        }

        return saida.toString();
    }

    /** "Internet Dedicada ; Firewall;" vira "Internet Dedicada;Firewall". */
    private String padronizarServicos(String servicos) {
        String limpo = texto(servicos);
        if (limpo.isEmpty()) return "";

        return Arrays.stream(limpo.split(";"))
                .map(this::limpar)
                .filter(s -> !s.isEmpty())
                .distinct()
                .collect(Collectors.joining(";"));
    }

    /** Duas letras ou vazio: a coluna uf tem length 2 no banco. */
    private String padronizarUf(String uf) {
        String limpo = limpar(uf).toUpperCase(Locale.ROOT);
        return limpo.matches("[A-Z]{2}") ? limpo : "";
    }

    /** Tira espaco da borda e espaco duplo entre palavras. Aceita null. */
    private String limpar(String texto) {
        return texto(texto).replaceAll("\\s{2,}", " ");
    }

    /** Nunca devolve null: o DTO agora aceita campo nulo em quase tudo. */
    private String texto(String valor) {
        return valor == null ? "" : valor.trim();
    }

    /** "IND." -> "ind", "Indústria" -> "industria": sem acento, sem pontuacao. */
    private String chave(String texto) {
        return Normalizer.normalize(texto(texto), Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "")
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]", "");
    }
}
