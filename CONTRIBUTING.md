# 协作与许可证

从课程分支切出 `feat/` 或 `fix/` 小分支。提交前复跑 `python -m unittest discover -s tests -v` 和 `python -m course.audit`，对算法改动另设 `runs/` 子目录留存同种子对照。PR 说明问题、对照、误差参照、受影响文件和失败案例。评审者检查数据分段、实验分母、许可证和回退覆盖，再决定合并。不提交班级名单、密钥、下载的语料或个人信息。

原始模型及绝大部分代码保留 [MIT](LICENSE) 和其中原作者声明。课程新增代码沿用 MIT；[SGDW](optimizers/sgdw.py) 保留原 [Apache-2.0](licenses/APACHE-2.0.txt) 声明。保留原始版权、许可及适用的变更通知；项目许可不替代数据集、第三方论文或依赖的许可。只链接外部论文与数据来源，不在分支中打包全文或原始语料。
