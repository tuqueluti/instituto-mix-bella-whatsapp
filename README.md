# Central de Atendimento Bella · Instituto Mix (WhatsApp & Calling)

Central unificada de atendimento com a **Bella** (assistente virtual oficial do Instituto Mix de Profissões) para conversas em texto, notas de áudio assíncronas e chamadas de voz bidirecionais pelo WhatsApp, acompanhada do painel operacional de 5 módulos para franquias e supervisão da rede.

## Abrir e Testar em Qualquer Lugar (GitHub Pages / Navegador Portátil)

Esta aplicação conta com modo duplo de execução:

1. **Modo Online Portátil (GitHub Pages / Vercel / Celular / Qualquer PC)**: Ao abrir a URL publicada no GitHub Pages, o sistema detecta automaticamente a ausência de backend local e inicializa **PostgreSQL real em WebAssembly (`@electric-sql/pglite` persistido em `IndexedDB`)** direto no navegador, carregando todas as fichas oficiais do catálogo, unidades `[DEMO]`, fila de retornos, permissões e chamadas de voz em português com a **Bella** (incluindo interrupção *barge-in*).
2. **Modo Servidor Completo (`npm run dev`)**: Sobe os três processos Node.js persistentes (`API & Webhooks` na porta `3080`, `Voice Gateway WebRTC/Live` na porta `3081` e `Queue Worker` com `FOR UPDATE SKIP LOCKED`), conectando ao PostgreSQL dedicado (`DATABASE_URL`) ou ao `PGlite` em `./data/pgdata`.

## Publicação Automática no GitHub Pages

O workflow [deploy-pages.yml](.github/workflows/deploy-pages.yml) compila o projeto, roda os 14 testes automatizados de homologação e publica automaticamente no **GitHub Pages** a cada *push* na branch `main`.

No seu repositório do GitHub:
1. Acesse **Settings -> Pages**.
2. Em **Build and deployment -> Source**, selecione **GitHub Actions**.
3. Acesse o link gerado (`https://<seu-usuario>.github.io/<nome-do-repositorio>/`) no celular ou computador para testar a Bella em qualquer lugar.

## Execução Local

```powershell
npm install
npm run dev
npm test
npm run build
```
