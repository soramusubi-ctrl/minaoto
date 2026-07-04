# 水音キーボード

Electron で動く、入力に合わせて水滴のような音が鳴るキーボードアプリです。

## 起動

```powershell
pnpm install
pnpm start
```

`npm install` / `npm start` でも動く構成ですが、この環境では `pnpm-lock.yaml` を同梱しています。

## 確認

```powershell
pnpm run check
```

物理キーボード入力、画面上キーボード、音量、余韻、ミュート、入力内容の保存に対応しています。

## 水音

`src/assets/` に同梱した WAV を再生します。音源を作り直す場合は次を実行します。

```powershell
pnpm run generate:sounds
```
