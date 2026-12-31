// Resolves once the fonts are in, or after two seconds without them. The page
// is out of sight until then (app.vue), and what arrives on it waits as well.
export function fontsIn() {
    return Promise.race([
        document.fonts.ready,
        new Promise(resolve => setTimeout(resolve, 2000)),
    ])
}
