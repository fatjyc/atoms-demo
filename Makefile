SHELL := /bin/bash

.PHONY: install rules clean dev build test help

.DEFAULT_GOAL := help

install: ## 安装依赖并同步 AI 规则
	@pnpm install
	@$(MAKE) rules
	@pnpm exec rulesync generate

rules: ## 同步 AI 规则到各工具（cursor/claudecode/opencode/codexcli）
	@pnpm exec rulesync generate

dev: ## 运行开发模式
	@pnpm dev

build: ## 构建项目
	@pnpm build

test: ## 运行测试
	@pnpm test

clean: ## 清理编译产物
	@pnpm clean

help: ## 显示帮助
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}'
