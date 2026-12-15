// Calls the finder on peon.gg every five minutes; the route does one small step and says what it did.
export default {
  async scheduled() {
    const response = await fetch("https://peon.gg/api/finder", { method: "POST" });
    if (!response.ok) throw new Error(`The finder answered ${response.status}`);
    console.log("Finder:", await response.text());
  },
};
