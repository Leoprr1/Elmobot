# 🤖 Elmobot

<div align="center">
    <img src="./assets/images/takeshi-bot.png" width="500">
</div>

<br />

<div align="center">
    <a href="https://github.com/Leoprr1/Elmobot">
        <img alt="Versión" src="https://img.shields.io/badge/Versión-10.0.0-blue">
    </a>
</div>

<br />

> Bot de WhatsApp multifuncional listo para usar.
## este bot fue creado utilizando de base el takeshi-bot original de guiireal
## el tutorial de instalacion de este bot Elmobot esta en el repositorio

[![Node.js](https://img.shields.io/badge/Node.js-26.14.0-green?logo=node.js)](https://nodejs.org/en)
[![Baileys](https://img.shields.io/badge/Baileys-7.2.4-purple?logo=whatsapp)](https://github.com/WhiskeySockets/Baileys)
[![PM2](https://img.shields.io/badge/PM2-Latest-online?logo=pm2)](https://pm2.keymetrics.io/)

---

## 📋 Índice

1. [Requisitos previos](#-requisitos-previos)
2. [Instalación del bot](#-instalación-del-bot)
3. [Vinculación con WhatsApp](#-vinculación-con-whatsapp)
4. [Actualización del proyecto](#-actualización-del-proyecto)
5. [Ejecución en segundo plano con PM2](#-ejecución-en-segundo-plano-con-pm2)
6. [Monitoreo y gestión](#-monitoreo-y-gestión)
7. [Actualización de librerías](#-actualización-de-librerías)
8. [Control de procesos](#-control-de-procesos)
9. [Actualizar librería Baileys](#-actualizar-librería-baileys)

---

## comandos de el bot

╭━━⪩ OWNER ⪨━━
▢ • `.updateytdlp` <-- *actualiza el sistema de descarga de musica y demas*
▢ • `.menugrupo` <-- *menu para administrar grupos globalmente*
▢ • `.private on/off` <-- *activa y desactiva el bot del privado global*
▢ • `.newtc on/off/status/reset` <-- *para el sistema de noticias global*
▢ • `.exec menu` <-- *menu de comandos para el cmd*
▢ • `.get-id` <-- *Devuelve el LID del contacto mencionado*
▢ • `.set-menu-image` <-- *cambia la imagen del grupo*
▢ • `.ping` <-- *verifica si el bot está en línea y tiempo de respuesta*
▢ • `.vaciar` <-- *vacia los chats del bot*
╰━━─「🌌」─━━

╭━━⪩ PERFIL ⪨━━
▢ • `.reg` <-- *para registrar tu perfil*
▢ • `.reg2` <-- *para actualizar tu perfil*
▢ • `.profile` <-- *para ver tu perfil*
▢ • `.profile @mencion` <-- *para ver el perfil de otra persona*
╰━━─「🧬」─━━

╭━━⪩ ADMINS ⪨━━
▢ • `.off` <-- *desactiva el bot en un grupo*
▢ • `.on` <-- *activa el bot en el grupo*
▢ • `.nsfw (1/0)` <-- *activa o desactiva los comandos cochinos*
▢ • `.only-admin (1/0)` <-- *activa esto y solo los admins pueden usar el bot*
▢ • `.only-admin (+/-) @mencion` <-- *le da autorizacion de utilizar el bot a usuarios individualmente*
▢ • `.anti-audio (1/0)`
▢ • `.anti-document (1/0)`
▢ • `.anti-event (1/0)`
▢ • `.anti-image (1/0)`
▢ • `.anti-link (1/0)`
▢ • `.anti-product (1/0)`
▢ • `.anti-sticker (1/0)`
▢ • `.anti-video (1/0)`
▢ • `.auto-responder (1/0)` <-- *para que el bot hable*
▢ • `.elmobotia (1/0)` <-- *para que hable más inteligente*
▢ • `.tyc (1/0)` <-- *manda noticias de TyC Sports al grupo*
▢ • `.agregar` <-- *para agregar a alguien al grupo*
▢ • `.ban` <-- *para eliminar gente del grupo*
▢ • `.mas-activos` <-- *muestra los mas activos*
▢ • `.afk` <-- *da información de los inactivos*
▢ • `.afkban` <-- *elimina a los que están afk más de 7 días*
▢ • `.clear` <-- *limpia el chat con un largo msj*
▢ • `.delete` <-- *borra un mensaje seleccionado*
▢ • `.promote` <-- *le da admin a alguien*
▢ • `.demote` <-- *le quita admin a un admin*
▢ • `.tag` <-- *etiqueta a todo el grupo*
▢ • `.link-group` <-- *dar el link del grupo*
▢ • `.mute` <-- *mutea a un usuario*
▢ • `.unmute` <-- *desmutea a un usuario*
▢ • `.warn` <-- *ponerle strikes a alguien*
▢ • `.unwarn` <-- *quita los strikes*
▢ • `.open` <-- *abre el grupo*
▢ • `.close` <-- *cierra el grupo*
▢ • `.reveal` <-- *revela el contenido de una ft o video*
▢ • `.welcome (1/0)` <-- *da la bienvenida a nuevos*
▢ • `.exit (1/0)` <-- *manda msj de despedida al salir*
╰━━─「🛡️」─━━

╭━━⪩ RPG ⪨━━
▢ • `.aventura` <-- *da esta lista en un mensaje sin todo el menú*
▢ • `.rpg setname` <-- *ponerte nombre en el juego*
▢ • `.rpg stats` <-- *ver tus estadísticas*
▢ • `.rpg clan info` <-- *para ver los comandos de clan*
▢ • `.rpg cooldowns` <-- *para ver los tiempos de espera activos de las actividades*
▢ • `.rpg inventory` <-- *ver tu inventario*
▢ • `.rpg daily` <-- *reclama la recompensa diaria*
▢ • `.rpg hunt | mine | fish | work` <-- *trabajas, da xp y dinero*
▢ • `.rpg gremio` <-- *ver el gremio*
▢ • `.rpg academia` <-- *para estudiar habilidades*
▢ • `.rpg casino` <-- *la timba bro*
▢ • `.rpg dungeon D1/D2/D3` <-- *da xp, dinero y objetos -- la D1 desde nivel 0, D2 desde nivel 20, D3 desde nivel 40*
▢ • `.rpg isla corrupta I1/I2/I3` <-- *da xp, dinero y objetos -- la I1 desde nivel 60, I2 desde nivel 80, I3 desde nivel 100*
▢ • `.rpg mazmorra legendaria L1/L2/L3` <-- *da xp, dinero y objetos -- la L1 desde nivel 150, L2 desde nivel 200, L3 desde nivel 250*
▢ • `.rpg evento-mascota` <-- *se juega de a 3 usuarios y podes conseguir un pokemon*
▢ • `.rpg menu dungeon` <-- *dungeon ancestral*
▢ • `.rpg shop` <-- *tienda básica de objetos*
▢ • `.rpg home` <-- *para comprarte una casa*
▢ • `.rpg limit` <-- *para activar el limit breaker que da x2 en ataque y defensa*
▢ • `.rpg buy <código>` <-- *comprar un item en la shop*
▢ • `.rpg equip <código>` <-- *equipar items*
▢ • `.rpg equip mascota <código>` <-- *equipar la mascota*
▢ • `.rpg unequip arma/armadura/mascota/itembox` <-- *quitar objetos equipados*
▢ • `.rpg use <código> (solo pociones)` <-- *tomar pociones*
▢ • `.rpg magia curar` <-- *curarte a vos mismo*
▢ • `.rpg magia curar @otrouser` <-- *curar a otro usuario*
▢ • `.rpg duel @usuario` <-- *mano a mano con otro usuario*
▢ • `.rpg asesinar @usuario` <-- *se la metes mientras duerme XD*
▢ • `.rpg ranking` <-- *ver top global*
▢ • `.rpg list <código> <precio>` <-- *vender items*
▢ • `.rpg list all` <-- *para vender todos los items del inventario principal*
▢ • `.rpg dar <dinero/item> <cantidad/código> @usuario` <-- *dar monedas a alguien*
▢ • `.rpg market` <-- *comprar items de otros usuarios*
▢ • `.rpg buyplayer <código> <vendedor>` <-- *comprar de otro usuario*
╰━━─「⭐」─━━

╭━━⪩ PRINCIPAL ⪨━━
▢ • `.formar-pareja` <-- *forma un top 5 parejas del grupo*
▢ • `.top infieles/fieles/putos/geys/travas/regalados/pijudos/romanticos/pelotudos/machos` <-- *da un top 10*
▢ • `.casarse` <-- *para eso obvio*
▢ • `.divorce` <-- *por si todo terminó*
▢ • `.infomatrimonio` <-- *ver cómo vas con tu amorcito*
▢ • `.fake-chat` <-- *responde un mensaje que nunca envió*
▢ • `.sticker` <-- *crear sticker desde imagen/video*
▢ • `.toimage` <-- *crear imagen desde sticker*
▢ • `.pm` <-- *descargar audios como música*
▢ • `.pv` <-- *descargar videos*
▢ • `.mp3` <-- *descargar audios como música en mp3*
▢ • `.tts` <-- *convierte un texto en audio*
▢ • `.abrazar`
▢ • `.besar`
▢ • `.bofetada`
▢ • `.cenar`
▢ • `.dado`
▢ • `.golpear` <-- *selecciona el mensaje de la otra persona y disfruta*
▢ • `.luchar`
▢ • `.matar`
╰━━─「🎡」─━━

╭━━⪩ NSFW ⪨━━
▢ • `.follar`
▢ • `.pete`
▢ • `.cum`
▢ • `.69`
▢ • `.rusa`
▢ • `.dominar`
▢ • `.cavalgar`
╰━━─「🥵」─━━

---

## 📌 Requisitos previos

para correr este bot debes de tener instalado node (se recomienda instalarlo con NVM en Windows usando `nvm install lts` y `nvm use lts`)

---

## 📥 Instalación del bot

para la instalacion del bot copia y pega esto en el cmd:

```cmd
cd C:\ruta donde quieras que se instale
git clone [https://github.com/Leoprr1/Elmobot.git](https://github.com/Leoprr1/Elmobot.git)
cd Elmobot
npm install

📱 Vinculación con WhatsApp
una vez completado arranca el bot con npm start para enlazar el bot al whatsapp con el QR,
cuando ya haya enlazado el bot al whatsapp cerra el proceso con control+C
🔄 Actualización del proyecto
para actualizar el bot con las nuevas modificaciones del github pone esto:

cd C:\ruta donde instalaste el bot\Elmobot
git pull

⚙️ Ejecución en segundo plano con PM2
luego para arrancar el bot con los siguientes comandos debes de instalar pm2:

npm install -g pm2

para arrancar el bot luego de hacer npm start y cerrar el cmd
copia y pega en el cmd todo esto hasta pm2 save --force:

pm2 install pm2-logrotate
cd C:\ruta donde instalaste el bot\Elmobot
set UV_THREADPOOL_SIZE=8 && pm2 start index.js --max-memory-restart 1000M --node-args="--expose-gc --max-old-space-size=1500 --no-warnings"
pm2 start backup-rpg.js --name "b"
pm2 save --force

si se te borran los procesos menos el pm2 logrotate en el pm2 monit
copia y pega en el cmd solo desde el cd C:\ruta donde instalaste el bot\takeshi-new hasta el pm2 save --force
(y bueno si se te borraron todos los procesos incluso el pm2 logrotate copia todo)
📊 Monitoreo y gestión
para ver todos los procesos solo pone (con las flechitas del teclado podes moverte del monit):

pm2 monit

(no hace falta poner el cd C:\ruta donde instalaste el bot)


📦 Actualización de librerías
esto es un check update, se encarga de buscar las ultimas actualizaciones de las librerias:

cd C:\ruta donde instalaste el bot\Elmobot
npm install -g npm-check-updates

una vez instalado solo pone esto cuando quieras ver si las librerias tienen actualizacion:
cd C:\ruta donde instalaste el bot\Elmobot
npm-check-updates  (ahi vas viendo que actualizar o no, por que hay actualizaciones no compatibles que pueden romper todo )

para actualizar de a una libreria a la vez:
npm install libreria@latest  (donde dice libreria es donde va el nombre que te dio el check update)

y si queres actualizar todo de una (NO RECOMENDABLE) pones:
cd C:\ruta donde instalaste el bot\Elmobot
npx npm-check-updates -u
npm install


🛠️ Control de procesos

para reiniciar el proceso del bot del pm2:
pm2 restart index

para pararlo:
pm2 stop index

para parar todos los procesos:
pm2 stop all


⚡ Actualizar librería Baileys
por si solo vas a actualizar el baileys:
cd C:\ruta donde instalaste el bot\Elmobot
npm install @whiskeysockets/baileys@latest

