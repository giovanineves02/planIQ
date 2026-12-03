package com.example.Backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

import java.time.LocalDate;

/**
 * Uma linha da aba upload_clientes, do jeito que o Pinia envia para
 * POST /api/clientes/validar e POST /api/upload.
 *
 * Por que quase nao ha validacao aqui
 * -----------------------------------
 * Antes este record exigia consultor, segmento, nivel em [ABC], faturamento
 * positivo e data preenchida. O problema e que o @Valid do Spring recusa a
 * LISTA INTEIRA na primeira violacao: uma celula vazia na linha 31 devolvia
 * 400 e derrubava as outras 39 linhas boas.
 *
 * Isso contraria a proposta do PlanIQ. A planilha preenchida a mao, com erro de
 * digitacao e celula faltando, e o caso de uso do sistema - nao a excecao a ser
 * recusada. Quem trata esses casos e o analytics-python/limpeza.py, que converte
 * o que da, deixa vazio o que nao da e devolve um relatorio de qualidade. Para
 * o Python ver a linha, ela precisa passar por aqui primeiro.
 *
 * Sobra so o que torna o registro impossivel de gravar:
 *   - codigo do cliente: e a chave que identifica o cliente no lote;
 *   - nome: a coluna nome e NOT NULL no banco (ver model/Cliente).
 *
 * O resto chega vazio ou nulo e segue para o ETL, que registra o ajuste.
 */
public record ClienteDTO(

        @NotBlank(message = "O codigo do cliente e obrigatorio")
        String codigoCliente,           // coluna codigo_cliente

        @NotBlank(message = "O nome do cliente e obrigatorio")
        String nomeCliente,             // coluna nome_cliente

        String consultor,               // coluna consultor (opcional)

        // Texto livre: a lista de SEGMENTOS do service so unifica sinonimos
        // ("IND." e "Industria" viram "Indústria"); segmento novo e aceito.
        String segmento,                // coluna segmento

        // A, B ou C - ou vazio, para o cliente nao classificado. O "D" que
        // aparece na amostra do projeto entra como vazio, sem derrubar a linha.
        @Pattern(regexp = "^$|[ABCabc]", message = "O nivel deve ser A, B ou C")
        String nivelCliente,            // coluna nivel_cliente

        // Pode vir nulo (celula vazia ou texto que nao e numero). Negativo e
        // zerado no service: faturamento negativo nao entra numa analise de
        // retorno, mas tambem nao e motivo para perder o cliente.
        Double faturamentoAnual,        // coluna faturamento_anual

        String servicosContratados,     // coluna servicos_contratados ("A;B;C")

        // Pode vir nula. Data impossivel ("31/02/2026", que existe na amostra)
        // o front ja converte para null, porque nem viraria LocalDate: falharia
        // na leitura do JSON, antes de chegar aqui (ver GlobalExceptionHandler).
        LocalDate dataContratacao,      // coluna data_contratacao

        String cidade,                  // opcional

        // Opcional. UF torta vira vazio no service, em vez de recusar a linha.
        String uf) {
}
