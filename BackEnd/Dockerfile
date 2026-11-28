# Build e execucao do backend no Render.
#
# Duas etapas de proposito: a primeira precisa do Maven e do JDK inteiro para
# compilar, a segunda nao - so da JRE para rodar. Separando, a imagem final
# fica com uma fracao do tamanho e sobe mais rapido no plano gratis.

# ---------------------------------------------------------------------------
# Etapa 1: compila o JAR
# ---------------------------------------------------------------------------
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /app

# O pom vem sozinho primeiro para o Docker guardar as dependencias em cache.
# Assim, mudanca em codigo nao refaz o download de tudo - so o passo seguinte.
COPY pom.xml .
RUN mvn -B dependency:go-offline

COPY src ./src
# skipTests: o Render nao e lugar de rodar teste; se um teste quebrar o deploy
# cai sem aviso util. Teste roda na maquina, antes do push.
RUN mvn -B clean package -DskipTests

# ---------------------------------------------------------------------------
# Etapa 2: imagem final, so com a JRE e o JAR
# ---------------------------------------------------------------------------
FROM eclipse-temurin:17-jre
WORKDIR /app

COPY --from=build /app/target/*.jar app.jar

# Documental apenas: quem decide a porta e a variavel PORT que o Render injeta,
# ja lida por server.port=${PORT:8080} no application.properties.
EXPOSE 8080

# MaxRAMPercentage=75: sem isso a JVM em container reserva so 25% da memoria
# para o heap. No plano gratis do Render (512 MB) isso daria ~128 MB, aperto
# demais para Spring Boot + Hibernate + Security - da OOM no boot ou no
# primeiro ETL. Os 25% restantes ficam para metaspace, threads e nativo.
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75.0", "-jar", "/app/app.jar"]
