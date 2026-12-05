# WireGuard Control Plane

A TypeScript API for managing WireGuard VPN servers and peers. The project is a hands-on networking and backend engineering demo built around an AWS EC2 WireGuard server.

The API stores server and device metadata in PostgreSQL, allocates tunnel IP addresses, and uses SSH to register or revoke peers on the WireGuard host.

## What it does

- Register WireGuard servers and store their endpoint and subnet metadata.
- Register devices using their WireGuard public keys.
- Allocate an available address from the `10.8.0.0/24` VPN range (`10.8.0.2`–`10.8.0.254`).
- Add and remove peers on the WireGuard interface through a restricted server-side helper.
- Generate a client configuration template.
- Report peer handshake time and traffic counters.
- Mark devices as revoked in PostgreSQL.

## Architecture

```text
Client / Admin
     |
     | HTTP
     v
Express + TypeScript API
     |
     +------> PostgreSQL
     |         Prisma
     |
     +------> SSH
               |
               v
        EC2 WireGuard host
               |
               v
          wg0 interface
```

PostgreSQL stores the control-plane state. WireGuard on EC2 handles the VPN tunnel and peer traffic. The API connects these two sides; it does not proxy VPN traffic itself.

## Tech stack

- Node.js and TypeScript
- Express 5
- PostgreSQL
- Prisma ORM
- Zod
- WireGuard
- AWS EC2
- SSH for remote peer management

## Prerequisites

- Node.js
- pnpm
- A PostgreSQL database
- A Linux host with WireGuard installed and an interface configured (the examples use an AWS EC2 Ubuntu instance)
- SSH access from the API host to the WireGuard host

## Getting started

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure environment variables

Create a `.env` file in the project root:

```env
PORT=3000
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/vpn_control"

WG_SSH_HOST=YOUR_EC2_PUBLIC_IP
WG_SSH_USER=ubuntu
WG_SSH_KEY_PATH=/absolute/path/to/your-ec2-key.pem
WG_INTERFACE=wg0

WG_SERVER_PUBLIC_KEY=YOUR_WIREGUARD_SERVER_PUBLIC_KEY
WG_SERVER_DNS=1.1.1.1
```

Use the connection URL and SSH key path for your own environment. Keep `.env` and private keys out of version control.

### 3. Prepare the WireGuard host

Configure WireGuard on the server before connecting the API. This project currently expects:

- Interface: `wg0`
- Server tunnel address: `10.8.0.1/24`
- Client address pool: `10.8.0.2` through `10.8.0.254`
- UDP listen port: `51820`

The WireGuard host needs a root-owned helper at `/usr/local/sbin/wg-peer-control`. The helper accepts only the `add` and `remove` actions, validates the peer public key and VPN address, then applies the change and saves the WireGuard configuration.

Allow the SSH user to execute that helper with sudo without a password by creating a sudoers entry with `visudo`:

```text
ubuntu ALL=(root) NOPASSWD: /usr/local/sbin/wg-peer-control
```

The API also uses `wg show wg0 dump` to read peer status. Configure narrowly scoped permission for that read-only command if the SSH user does not already have it. Do not grant the API unrestricted root access.

### 4. Set up the database

Apply the Prisma migration and generate the client:

```bash
pnpm prisma migrate dev --name init
pnpm prisma generate
```

Use the Prisma configuration file in the repository root and make sure `DATABASE_URL` is set.

### 5. Run the API

Development mode:

```bash
pnpm dev
```

Type-check:

```bash
pnpm typecheck
```

The default API port is `3000`.

## API endpoints

All routes are currently unauthenticated. Keep this service on a trusted development network; add authentication and authorization before exposing it to the internet.

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| POST | `/api/servers` | Register a VPN server |
| GET | `/api/servers` | List registered VPN servers |
| POST | `/api/devices` | Register a device and add its WireGuard peer |
| GET | `/api/devices/:id/config` | Generate a client configuration template |
| GET | `/api/devices/:id/status` | Read peer handshake and transfer counters |
| DELETE | `/api/devices/:id` | Remove the peer and mark the device revoked |

### Register a VPN server

```bash
curl -X POST http://localhost:3000/api/servers \
  -H "Content-Type: application/json" \
  -d '{
    "name": "primary",
    "endpoint": "YOUR_EC2_PUBLIC_IP:51820",
    "subnet": "10.8.0.0/24"
  }'
```

Use the returned server ID when registering a device.

### Register a device

Generate the client's keypair on the client device. Send only its public key to the API; never send the private key.

```bash
wg genkey | tee client_private.key | wg pubkey > client_public.key
chmod 600 client_private.key
cat client_public.key
```

Then register the public key:

```bash
curl -X POST http://localhost:3000/api/devices \
  -H "Content-Type: application/json" \
  -d '{
    "name": "laptop",
    "publicKey": "CLIENT_PUBLIC_KEY",
    "serverId": "SERVER_ID"
  }'
```

The response includes the device ID and assigned VPN address. The generated configuration endpoint returns the server-side template; add the client's private key locally under its `[Interface]` section before bringing up the tunnel.

### Check status and revoke a device

```bash
curl http://localhost:3000/api/devices/DEVICE_ID/status
```

```bash
curl -X DELETE http://localhost:3000/api/devices/DEVICE_ID
```

Revocation removes the peer from the WireGuard interface and changes its database status to `REVOKED`. It will disconnect that device if it is currently connected.

## Current scope and limitations

This is a learning project and a small control-plane API, not a production VPN service.

- The address allocator currently uses a fixed `10.8.0.0/24` pool; it does not derive the pool from each server's stored subnet.
- Concurrent device registrations can race for the same free address. The database uniqueness constraint prevents duplicate persisted addresses, but allocation retry/locking is not implemented yet.
- PostgreSQL and WireGuard do not share a transaction. Registration performs a compensating cleanup if peer setup fails; this is not a fully atomic distributed operation.
- API routes do not yet implement authentication, authorization, rate limiting, or audit logging.
- The generated client configuration is a template and intentionally does not contain a client private key.
- The status endpoint uses recent handshake time as a connection heuristic; it is not a guarantee that the peer currently has working internet connectivity.

## Security notes

- Never commit WireGuard private keys, EC2 SSH private keys, or your `.env` file.
- Generate and retain each client private key on that client device.
- Restrict SSH access and sudo permissions to the minimum required commands.
- Do not expose the unauthenticated API publicly.
- Review firewall rules and WireGuard forwarding/NAT configuration on the server separately.

## License

No license has been specified yet.
