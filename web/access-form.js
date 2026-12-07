import { ceremonyRequest } from "./sync.js";

const form = document.getElementById("access-form");
const input = document.getElementById("access-input");
const button = form.querySelector("button");
const error = document.getElementById("access-error");
const pairing = form.dataset.action === "pair";

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const value = input.value;
  const path = pairing ? "/api/display/pair" : "/api/organizer/login";
  const data = pairing ? { code: value } : { password: value };
  error.textContent = "";
  button.disabled = true;

  try {
    const { response, body } = await ceremonyRequest(path, data);
    if (response.ok) {
      location.replace(pairing ? "/display" : "/control");
      return;
    }
    error.textContent = body.error;
    input.focus();
    input.select();
  } catch {
    error.textContent = "Could not connect. Check the connection and try again.";
  }
  button.disabled = false;
});
