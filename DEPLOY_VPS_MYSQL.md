# FIRE GESTÃO — Guia Completo: MySQL Local + Transferência via GitHub para VPS

Este guia explica passo a passo como enviar o sistema para o **GitHub**, configurar o **MySQL local** na sua VPS Linux (Ubuntu/Debian) e rodar o **FIRE GESTÃO** em modo de produção com **PM2** e **Nginx + HTTPS**.

---

## 1. Enviar o projeto para o GitHub

### Opção A — Direto pelo botão do AI Studio (mais rápido)
1. Clique no botão **GitHub** exibido no chat ou na barra superior do AI Studio.
2. Conecte sua conta do GitHub e escolha criar um **repositório privado** (ex.: `fire-gestao`).
3. Confirme o envio/sincronização do código.

### Opção B — Via linha de comando (caso tenha baixado o projeto)
```bash
git init
git add .
git commit -m "Versao inicial FIRE GESTAO com MySQL local"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/fire-gestao.git
git push -u origin main
```

> **Importante:** Nunca envie o arquivo `.env` com senhas reais para o GitHub (o `.gitignore` já protege o `.env`). Apenas o `.env.example` vai para o repositório.

---

## 2. Preparar a VPS Linux (Ubuntu 22.04 / 24.04 ou Debian 12)

Acesse sua VPS via SSH:
```bash
ssh root@IP_DA_SUA_VPS
```

Atualize pacotes e instale **Git**, **MySQL Server 8**, **Nginx** e **Node.js 22 LTS**:
```bash
apt update && apt upgrade -y
apt install -y git curl ca-certificates gnupg mysql-server nginx

# Instalar Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs

# Instalar PM2 globalmente (mantém o sistema sempre online)
npm install -g pm2

# Conferir versões
node -v
npm -v
mysql --version
```

---

## 3. Configurar o Banco de Dados MySQL Local

Inicie e ative o serviço MySQL:
```bash
systemctl enable --now mysql
```

Crie o banco de dados `fire_gestao` e um usuário dedicado com senha forte (substitua `TROQUE_ESTA_SENHA_FORTE`):
```bash
mysql -u root <<'SQL'
CREATE DATABASE IF NOT EXISTS fire_gestao
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'firegestao'@'localhost'
  IDENTIFIED BY 'TROQUE_ESTA_SENHA_FORTE';

GRANT ALL PRIVILEGES ON fire_gestao.* TO 'firegestao'@'localhost';
FLUSH PRIVILEGES;
SQL
```

---

## 4. Clonar do GitHub na VPS e Configurar o `.env`

```bash
mkdir -p /var/www
cd /var/www
git clone https://github.com/SEU_USUARIO/fire-gestao.git
cd fire-gestao
```

> Se o repositório for **privado**, use uma chave SSH (`git@github.com:SEU_USUARIO/fire-gestao.git`) ou um Personal Access Token (PAT) do GitHub ao clonar.

Crie o arquivo `.env` a partir do modelo:
```bash
cp .env.example .env
nano .env
```

Preencha com seus dados locais:
```env
PORT=3000
NODE_ENV=production

# MySQL Local
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=firegestao
MYSQL_PASSWORD=TROQUE_ESTA_SENHA_FORTE
MYSQL_DATABASE=fire_gestao

# Segurança da API (opcional: gere um token aleatório longo ou deixe vazio para usar sessão de login)
API_TOKEN=
VITE_API_URL=/api
VITE_API_TOKEN=
VITE_API_POLL_INTERVAL_MS=20000
```

> **Dica:** Você pode importar manualmente o SQL com:
> ```bash
> mysql -u firegestao -p fire_gestao < database/schema.sql
> ```
> Mas mesmo que pule esse passo, o servidor executa `database/schema.sql` **automaticamente** na primeira inicialização e cria todas as **16 tabelas** (`clients`, `suppliers`, `products`, `stock_movements`, `service_orders`, `direct_sales`, `cash_sessions`, `cash_movements`, `payment_receipts`, `general_expenses`, `employees`, `vehicles`, `vehicle_maintenances`, `appointments`, `app_state_store`, `auth_users`).

---

## 5. Instalar Dependências, Compilar e Iniciar em Produção

```bash
cd /var/www/fire-gestao
npm install
npm run build

# Iniciar com PM2
pm2 start npm --name fire-gestao -- start
pm2 save
pm2 startup
```

Teste se o servidor e o MySQL estão respondendo:
```bash
curl -s http://127.0.0.1:3000/api/health
```
Resposta esperada:
```json
{"status":"ok","mode":"production","database":{"driver":"mysql","configured":true,"connected":true}}
```

---

## 6. Publicar com Domínio e HTTPS (Nginx + Certbot)

Crie o arquivo `/etc/nginx/sites-available/fire-gestao`:
```nginx
server {
    listen 80;
    server_name seu-dominio.com.br;

    client_max_body_size 20M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Ative o site e gere o certificado SSL gratuito:
```bash
ln -s /etc/nginx/sites-available/fire-gestao /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx

apt install -y certbot python3-certbot-nginx
certbot --nginx -d seu-dominio.com.br
```

---

## 7. Como Atualizar no Futuro (GitHub → VPS)

Sempre que fizer melhorias e enviar para o GitHub, basta rodar na VPS:
```bash
cd /var/www/fire-gestao
git pull origin main
npm install
npm run build
pm2 restart fire-gestao
```

## 8. Backup Automático do MySQL (Recomendado)

Para fazer backup diário do banco MySQL:
```bash
mysqldump -u firegestao -p'TROQUE_ESTA_SENHA_FORTE' fire_gestao > /root/backup_fire_gestao_$(date +%F).sql
```
