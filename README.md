# Reserva Chat — Back-end

API do app Reserva Chat: Node + Express 5 + Prisma 6 + SQLite.

## Rodar localmente

```bash
npm install
cp .env.example .env   # preencha JWT_SECRET (obrigatório)
npx prisma generate
npx prisma db push     # cria/atualiza as tabelas no SQLite
npm run dev            # http://localhost:4000/api
```

O app mobile encontra esta API automaticamente pelo IP do Mac na
mesma Wi-Fi (porta 4000). No emulador Android usa `10.0.2.2:4000`.

## Segurança

- `JWT_SECRET` longo e aleatório (`openssl rand -hex 32`); o servidor
  não sobe sem ele.
- Login/cadastro/recuperação têm rate limit contra força bruta.
- Em produção: sirva atrás de HTTPS, defina `CORS_ORIGINS` e
  `NODE_ENV=production`, e troque o SQLite por PostgreSQL se o
  volume crescer.
- A assinatura VIP é demonstrativa: nenhum pagamento é cobrado.
  Para cobrar de verdade, integre um gateway (ex.: Pix) e só ative
  o VIP após a confirmação do pagamento.
- Upload de imagens/currículos ainda não existe: os campos aceitam
  apenas URLs http(s). Para upload real, use um storage (S3, R2…)
  e salve a URL retornada.
