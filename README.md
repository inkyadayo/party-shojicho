# パーティ所持帳（共有用の単体Web版）
知り合いに使ってもらうための、静的ファイルだけで動くWeb版です（サーバー・アカウント不要）。
個数は各自の端末（ブラウザのlocalStorage、キー`mpp-counts-v1`）にだけ保存され、ページ下部のバックアップで書き出し・読み込みできます。
商品リストを更新するときは、別の版の`catalog.json`（`price`を除く）から`catalog.json`を作り直し、`img`は商品ごとの対応表からPokeAPI/sprites（`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/…`）の画像URLにしてください。対応表はPokeAPI/pokeapiのCSV（ポケモン・フォルム・どうぐの日本語名）と、PokeAPI/spritesのファイル一覧を突き合わせて作ります（セット・シール・その他は、みがわりのドット絵`sprites/pokemon/substitute.png`にします）。公式サイトの画像は使いません。
