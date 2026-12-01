# Bitácora · 01 Docker en la VM

VM del grupo: Debian 13, hostname `vm-pri`, IP `10.56.31.46`. Usuario propio: `anana` (con sudo).

## Antes de comenzar

| Fecha | Comando | Para qué | Resultado / problema | Cómo lo resolví |
|---|---|---|---|---|
| 2026-11-20 | Consola de la VM en Cockpit (`vm-pri login:`) | Entrar a la VM | El usuario era de una compañera; la consigna pide uno propio | Entré con esa cuenta solo para crear el mío |
| 2026-11-20 | `sudo adduser anana` | Crear mi usuario | `user is not allowed to execute adduser as root`: la cuenta no tenía sudo | Pasé a root con `su -` |
| 2026-11-20 | `su -` | Ser administrador | Entró con la contraseña de root | — |
| 2026-11-20 | `apt update && apt install -y sudo` | Asegurar sudo | `sudo` ya estaba en su última versión | — |
| 2026-11-20 | `adduser anana` | Crear el usuario | Las contraseñas no coincidieron la primera vez | Repetí con la misma contraseña las dos veces |
| 2026-11-20 | `usermod -aG sudo anana` | Dar permisos de administrador | OK. Con `sudo whoami` responde `root` | — |
| 2026-11-20 | `echo "127.0.1.1 vm-pri" >> /etc/hosts/` | Quitar el aviso `unable to resolve host vm-pri` | Falló: `Es un directorio` (le puse una `/` de más al final) | Sin la barra final: `/etc/hosts` |
| 2026-11-20 | `ip a` | Obtener la IP | `10.56.31.46` en `enp1s0` | — |
| 2026-11-20 | `sudo apt install -y openssh-server` + `sudo systemctl enable --now ssh` | Verificar SSH | Ya estaba instalado. Avisos `AF_VSOCK ... Cannot assign requested address` (la VM no tiene vsock) | Son inofensivos, no afectan a SSH |
| 2026-11-20 | `ssh user@10.56.31.46` (desde la compu de la escuela) | Verificar acceso SSH | Dos intentos fallaron por tipeo (`@@` y `..` en la IP) | Escribirla bien: `usuario@10.56.31.46` |
| 2026-11-20 | `sudo apt update && sudo apt upgrade -y` | Actualizar el sistema | 23 paquetes (incluye Docker y kernel) | Esperé a que termine; no hace falta repetirlo cada vez |
| 2026-11-20 | `docker --version` / `docker compose version` | Comprobar Docker | Ya estaba instalado: Docker 29.9.2 y Compose v5.6.1 | No se reinstaló |

**Decisión:** como Docker y Compose ya estaban en la VM, no se reinstalaron; se documentó cómo se verificó.

## Prácticas iniciales (completar en la escuela)

| Fecha | Comando | Para qué | Resultado / problema | Cómo lo resolví |
|---|---|---|---|---|
| | `docker run hello-world` | Probar que mi usuario usa Docker | | Si da `permission denied`: `sudo usermod -aG docker anana`, cerrar sesión y volver a entrar |
| | `docker run -d --name web -p 8080:80 nginx` | A. Contenedor simple | | |
| | `docker ps`, `docker logs web`, `docker stop web`, `docker rm web` | A. Administrarlo | | |
| | `docker build -t mi-web:1.0 .` | B. Imagen desde un Dockerfile | | |
| | `docker volume create datos` + dos `docker run --rm -v datos:/data alpine ...` | C. Persistir datos | | |
| | `docker network create mi-red` + `docker run --network mi-red ...` | D. Conectar contenedores por nombre | | |

## Proyecto (TP 02) y monitoreo (TP 07)

| Fecha | Comando | Para qué | Resultado / problema | Cómo lo resolví |
|---|---|---|---|---|
| | `git clone ... /opt/proyecto` | Clonar el repo del grupo | | |
| | `docker compose up -d --build` | Levantar Pico Park + monitoreo | | |
| | Prometheus → Status → Targets | Ver que `node`, `pico-park` y `prometheus` estén UP | | |
| | Grafana → importar dashboard 1860 | Panel de la VM | | |
| | Uptime Kuma → monitor a `http://pico-park:3000/healthz` | Vigilar que el juego esté arriba | | |

## Capturas a sacar

`docker --version`, `docker compose version`, `docker ps`, cada práctica A–D, el juego con los jugadores conectados, Grafana con el dashboard y Uptime Kuma en verde.
