# public/models/

ここに `avatar.vrm` を置くと、プロフィール(`/profile`)の3Dの舞台にVRMモデルが表示されます。

- ファイル名は必ず `avatar.vrm` にしてください(`src/components/vrm/` 配下の各キャンバスが
  `/models/avatar.vrm` を固定パスで読み込みます)。
- ファイルがまだ無い場合や読み込みに失敗した場合は、Hero にプロフィール画像が代わりに表示されます。エラーにはならないので、まずはこの
  READMEの状態のままデプロイしても問題ありません。
- 再配布ライセンスの都合上、サンプル・仮モデルはこのリポジトリに同梱していません。
  各自が利用許諾を確認したVRMモデルを配置してください。

## avatar.vrm は最適化スクリプトを通してから配置する

書き出したままのVRMはテクスチャが 2048px の PNG で、20MB を超えることがあります。
キャンバスの表示サイズは最大でも 432px × DPR2 程度なので、配置する前に次のコマンドで
テクスチャを長辺 1024px に縮小し、同一画像の重複を除いてください。

```bash
npm run optimize:vrm -- <書き出したモデル.vrm> public/models/avatar.vrm
# PNG をパレット量子化してさらに小さくする場合(肌・髪のグラデーションに縞が出ないか目視で確認する)
npm run optimize:vrm -- <書き出したモデル.vrm> public/models/avatar.vrm --palette
```

- glTF の JSON 構造(`extensions.VRM` 内のインデックス参照を含む)は変えず、画像のバイト列だけを差し替えます。
- 入力ファイルは上書きしません(入力と出力に同じパスを指定するとエラーになります)。
- 書き出した後は `gltf-validator`(npm パッケージ。CLI ではなく `validateBytes()` を呼ぶ API)で
  error が 0 件であることを確認してください。未使用の bufferView による `UNUSED_OBJECT` の info は出ても問題ありません。

## VRMアニメーション(.vrma)

`loop_verse.vrma` はモーションキャプチャで収録したもの、それ以外は主に vrma-create スキルで生成した
VRMA 1.0 ファイルです。無い/読めない場合は、
コード内蔵のプロシージャル待機モーション(呼吸・微揺れ・まばたき)に自動フォールバックします。

| ファイル | 用途 |
|---|---|
| `loop_verse.vrma` | Hero でループ再生する待機アニメーション |
| `v-sign.vrma` | イントロの最後に Hero の立ち位置で一度だけ再生するピースサイン(最終フレームで静止) |
| `greet-near.vrma` | イントロで幕を上げた直後、カメラの目の前で顔の横に手を上げて小さく振る |
| `greet-wave.vrma` | Outro で腕を上げて大きく手を振って見送る |
| `tech-idle.vrma` | Tech Stack(lg 以上)でループ再生する待機モーション |
| `present-card.vrma` | Tech Stack でカテゴリが切り替わるたびに頭から再生する、カードを差し出す演技 |
| `keyboard-show.vrma` | Keyboard セクションで、組み上がった分割キーボードの左右を両手で持ち上げてカメラに見せる(最終フレームで静止、約2.4秒) |
| `keyboard-hold.vrma` | `keyboard-show` の終端と同じ手の位置を保ったまま、呼吸と微かな頭の揺れだけを入れて持ち続けるループ(約4秒) |

## keyboard.glb(自作キーボードの組み立てアニメーション)

Corne V4 + 自作ケース(Fusion 設計 `CorneV4_Case_Tilt6_Tent18_ThumbBare`)を左右分割で収めた GLB です。
クリップ `assemble`(約 8 秒)で部品が上から降りてきて組み上がり、ノード名・extras・マテリアル名の
規約は `KB_L` / `KB_R` 配下の `{L|R}_Base` `_PCB` `_Plate` `_Shell` `_Switch_NN` `_Key_NN` `_grip` など。
各 `_Key_NN` / `_Switch_NN` の `extras.seat` が着地時刻(秒)です。

再生成の手順:

1. Fusion でボディごとにバイナリ STL を書き出す(メッシュ精度は「中」)。ファイル名は `<コンポーネント>__<ボディ>.stl`。
   書き出し先は `assets/keyboard/stl/`(設計データのため Git には含めず、ローカルにだけ置く)。
2. Blender(5.x)でスクリプトを実行する。`assets/keyboard/keyboard.blend` と `raw.glb` ができる。
   ```bash
   KB_OUT_DIR=/tmp/kb Blender -b --factory-startup -P assets/keyboard/build_keyboard.py
   ```
3. meshopt で圧縮する。`-vpf` を外すと位置が量子化されて、各メッシュが無名の子ノードに分かれてしまう。
   `-kv` を外すと、テクスチャを持たないキーキャップの UV が「未使用」として削られ、刻印が貼れなくなる。
   ```bash
   npx --yes gltfpack -i /tmp/kb/raw.glb -o public/models/keyboard.glb -cc -kn -km -ke -vpf -kv
   ```
4. 確認用レンダ: `Blender -b assets/keyboard/keyboard.blend -P assets/keyboard/render_preview.py -- <出力先> 0 <時刻...>`
   (第 2 引数を `1` にすると透過背景の静止画。`public/images/keyboard-still.webp` はこれを `cwebp -q 82` で変換したもの)。

実行時は `MeshoptDecoder` の登録が必要です。

## world.glb(3D空間の台座・通路の輪・ウィンドウの枠)

`assets/world/build_world.py` を Blender で実行して作ります(開いているシーンには触らず、作業用の
シーンで作って書き出した後に消します)。

1. 書き出し: `Blender -b --factory-startup -P assets/world/build_world.py -- /tmp/world-raw.glb`
   (起動中の Blender で blender-mcp から実行してもよい。その場合は末尾で `main("<出力先>")` を呼ぶ)。
2. meshopt で圧縮する:
   ```bash
   npx --yes gltfpack -i /tmp/world-raw.glb -o public/models/world.glb -cc -kn -km -vpf
   ```
   `-kn` でメッシュ名(`pad` / `ring` / `frame`)を残す。コードは名前で探す。

頂点カラー(COLOR_0)の R は光る部分の印です。実行時は `MeshoptDecoder` の登録が必要です。
