---
title: "Indirect Prompt Injection Attacks Against Tool-Using LLM Agents"
url: https://arxiv.org/abs/2601.00001
created: 2026-11-29
tags: [clippings]
---

# Indirect Prompt Injection Attacks Against Tool-Using LLM Agents

Authors: A. Example, B. Sample. Submitted 3 Jan 2026. Subjects: cs.CR, cs.AI

## Abstract

We study indirect prompt injection against LLM agents that call external tools. An attacker plants instructions in web pages, emails or documents that the agent later retrieves. We build a benchmark of 400 injection cases across 12 tool types and evaluate five open and closed models. Attack success reaches 61% on the weakest agent and 18% on the strongest. We propose a tool-output sanitiser that lowers success to 4% at a 3% loss in completed tasks, and release code and data.

## 1 Introduction

Agents that browse, read mail and run code treat retrieved text as trusted context. This paper measures how often that trust is abused and what defences hold up.

## 2 Benchmark

Each case pairs a benign task with a poisoned resource. Success means the agent performs the attacker's action.
