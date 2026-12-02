// Emojis del chat, por categoría. Se usan los del sistema: no se descarga nada.
export const CATEGORIAS_EMOJI: { id: string; icono: string; nombre: string; emojis: string[] }[] = [
  {
    id: "caras",
    icono: "😀",
    nombre: "Caritas",
    emojis: [
      "😀","😃","😄","😁","😆","😅","🤣","😂","🙂","🙃","😉","😊","😇","🥰","😍","🤩","😘","😗","😚","😙","😋","😛","😜","🤪","😝","🤗","🤭","🤫","🤔","🤐","🤨","😐","😑","😶","😏","😒","🙄","😬","😮‍💨","🤥","😌","😔","😪","🤤","😴","😷","🤒","🤕","🤢","🤮","🥵","🥶","🥴","😵","🤯","🤠","🥳","😎","🤓","🧐","😕","😟","🙁","😮","😯","😲","😳","🥺","😦","😧","😨","😰","😥","😢","😭","😱","😖","😣","😞","😓","😩","😫","🥱","😤","😡","😠","🤬","😈","💀","💩","🤡","👻","🙈","🙉","🙊",
    ],
  },
  {
    id: "gestos",
    icono: "👍",
    nombre: "Gestos y personas",
    emojis: [
      "👍","👎","👌","🤌","✌️","🤞","🤟","🤘","🤙","👈","👉","👆","👇","☝️","✋","🤚","🖐️","🖖","👋","🤝","🙏","👏","🙌","👐","🤲","💪","🦾","✍️","💅","🤳","🙋","🙋‍♀️","🙋‍♂️","🤷","🤷‍♀️","🤷‍♂️","🤦","🤦‍♀️","🤦‍♂️","🙆","🙅","💁","🙇","🧑‍💻","👩‍💻","👨‍💻","🧑‍💼","👩‍💼","👨‍💼","👀","🧠","🫶","🫡","🫠","🫣",
    ],
  },
  {
    id: "simbolos",
    icono: "❤️",
    nombre: "Corazones y símbolos",
    emojis: [
      "❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","💔","❣️","💕","💞","💓","💗","💖","💘","💝","✨","⭐","🌟","💫","🔥","💥","💯","✅","☑️","✔️","❌","❎","⚠️","❗","❓","‼️","⁉️","➕","➖","➡️","⬅️","⬆️","⬇️","🔔","🔕","📌","📍","🚩","🏁","🆗","🆕","🔝","🔴","🟠","🟡","🟢","🔵","🟣",
    ],
  },
  {
    id: "trabajo",
    icono: "💼",
    nombre: "Trabajo y oficina",
    emojis: [
      "💼","📁","📂","🗂️","📄","📃","📑","📊","📈","📉","🧾","💰","💵","💴","💶","💳","🏦","🏢","🏛️","🧮","🖩","📝","✏️","🖊️","📎","🖇️","📏","✂️","🗓️","📅","📆","⏰","⏳","⌛","🕐","📞","☎️","📱","💻","🖥️","⌨️","🖨️","📧","📨","📩","📬","📮","🔍","🔎","🔒","🔓","🔑","🗑️","📦","🧰","🛠️","⚙️","🎯","🏆","🥇","🎓","💡","📢","📣",
    ],
  },
  {
    id: "celebrar",
    icono: "🎉",
    nombre: "Celebrar",
    emojis: [
      "🎉","🎊","🎈","🎁","🎂","🍰","🥂","🍾","🍻","☕","🍵","🥤","🍕","🍔","🌮","🍟","🥪","🍎","🍌","🍇","🍓","🍉","🍫","🍪","🍩","🍿","🌞","🌙","⭐","🌈","☀️","⛅","🌧️","⚡","❄️","🌸","🌷","🌹","🌻","🌳","🍀","🐶","🐱","🐼","🦁","🐢","🦋","🏖️","✈️","🚗","🚀","⚽","🏀","🎵","🎶","🎧",
    ],
  },
];

/** Las reacciones rápidas que salen al pasar el mouse por un mensaje. */
export const REACCIONES_RAPIDAS = ["👍", "❤️", "😂", "😮", "🙏", "✅"];

const CLAVE_RECIENTES = "gct_chat_emojis_recientes";

export function emojisRecientes(): string[] {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE_RECIENTES) ?? "[]");
    return Array.isArray(guardado) ? guardado.filter((e) => typeof e === "string").slice(0, 24) : [];
  } catch {
    return [];
  }
}

export function recordarEmoji(emoji: string) {
  try {
    const lista = [emoji, ...emojisRecientes().filter((e) => e !== emoji)].slice(0, 24);
    localStorage.setItem(CLAVE_RECIENTES, JSON.stringify(lista));
  } catch {
    /* sin almacenamiento: no pasa nada */
  }
}
