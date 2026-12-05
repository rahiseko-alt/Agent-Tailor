import { afterEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { hostGuard, requireAppToken, resolveAppToken } from "./security.js";

function mockRes() {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res as unknown as Response & {
    status: ReturnType<typeof vi.fn>;
    json: ReturnType<typeof vi.fn>;
  };
}

function mockReq(partial: Partial<Request>): Request {
  return { headers: {}, path: "/", ...partial } as Request;
}

describe("requireAppToken", () => {
  it("トークンが無いリクエストは401にする", () => {
    const mw = requireAppToken("test-token");
    const res = mockRes();
    const next = vi.fn() as unknown as NextFunction;
    mw(mockReq({ path: "/store" }), res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("トークンが違うリクエストは401にする", () => {
    const mw = requireAppToken("test-token");
    const res = mockRes();
    const next = vi.fn() as unknown as NextFunction;
    mw(
      mockReq({ path: "/store", headers: { "x-app-token": "wrong" } }),
      res,
      next,
    );
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("正しいトークンのリクエストは通す", () => {
    const mw = requireAppToken("test-token");
    const res = mockRes();
    const next = vi.fn() as unknown as NextFunction;
    mw(
      mockReq({ path: "/store", headers: { "x-app-token": "test-token" } }),
      res,
      next,
    );
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it("URLクエリのトークンは受け付けず401にする", () => {
    const mw = requireAppToken("test-token");
    const res = mockRes();
    const next = vi.fn() as unknown as NextFunction;
    mw(
      mockReq({ path: "/store", query: { token: "test-token" } }),
      res,
      next,
    );
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("ヘルスチェックはトークンなしで通す", () => {
    const mw = requireAppToken("test-token");
    const res = mockRes();
    const next = vi.fn() as unknown as NextFunction;
    mw(mockReq({ path: "/health" }), res, next);
    expect(next).toHaveBeenCalled();
  });
});

describe("hostGuard", () => {
  it("localhost 以外の Host は403にする", () => {
    const res = mockRes();
    const next = vi.fn() as unknown as NextFunction;
    hostGuard(mockReq({ headers: { host: "evil.example.com" } }), res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("127.0.0.1 の Host は通す", () => {
    const res = mockRes();
    const next = vi.fn() as unknown as NextFunction;
    hostGuard(mockReq({ headers: { host: "127.0.0.1:4004" } }), res, next);
    expect(next).toHaveBeenCalled();
  });
});

describe("resolveAppToken", () => {
  afterEach(() => {
    delete process.env.APP_TOKEN;
  });

  it("環境変数 APP_TOKEN があればそれを使う", () => {
    process.env.APP_TOKEN = "env-token";
    expect(resolveAppToken("/tmp/app-token-test-unused")).toBe("env-token");
  });
});
