# Building the extension

Requirements: Node.js 26 (includes npm) and the `zip` command.

Run:

    ./build-extension.sh

The script runs `npm ci`, builds the `lib` folder with rollup, and produces `singlefile-extension-firefox.zip`.

## Personal build

This fork includes custom site rules. The Woleet API key placeholder remains in the package unless a build key is supplied locally. Keep keys and local packages out of Git.
