import { createReportFieldSqlHandler } from './reportFieldSqlModel.mjs';

const response = {
  statusCode: 200,
  setHeader() {},
  end(body) { process.stdout.write(JSON.stringify({ status: this.statusCode, body: JSON.parse(body) })); },
};
await createReportFieldSqlHandler(process.env)(Object.assign(process.stdin, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
}), response);
