import assert from "node:assert/strict";
export async function mockGoogle(page, handler) {
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `(window.google ??= {}).accounts = { oauth2: { initTokenClient(opts) {
      if (opts.scope !== 'https://www.googleapis.com/auth/drive.file') throw Error('scope');
      return { requestAccessToken() { opts.callback({access_token:'mock-token'}) } };
    } } };`,
    }),
  );
  await page.route("https://apis.google.com/js/api.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.gapi = { load(_,opts) {
      class Builder {
        constructor(kind){ this.project=kind==="files" }
        setAppId(){return this} setDeveloperKey(){return this} setOAuthToken(){return this}
        enableFeature(){return this} setIncludeFolders(){return this} setSelectFolderEnabled(){return this}
        setParent(){this.child=true;return this} setMimeTypes(){return this}
        addView(v){this.project=v.project;this.child=v.child;return this} setCallback(cb){this.cb=cb;return this}
        build(){return this} dispose(){} setVisible(){
          this.cb({action:'picked',docs:[this.project ? {id:'backup',name:'test.fotoflex'} : this.child ?
            {id:'mock-file',name:'Selected.jpg',mimeType:'image/jpeg'} :
            {id:'mock-folder',name:'Trips',mimeType:'application/vnd.google-apps.folder'}]});
        }
      }
      (window.google ??= {}).picker={PickerBuilder:Builder, DocsView:Builder, ViewId:{DOCS:"files"},Feature:{},Action:{PICKED:'picked'}};
      opts.callback();
    } };`,
    }),
  );
  await page.route("https://www.googleapis.com/**", (route) => {
    assert.equal(route.request().headers().authorization, "Bearer mock-token");
    return handler(route, new URL(route.request().url()));
  });
}
