// 試す画面では本物の表を使わないので、google-spreadsheet の代わりの空の部品。
export class GoogleSpreadsheet {
  constructor() {
    throw new Error('試す画面では本物の表は使いません');
  }
}
