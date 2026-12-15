# Operate on terraform show -json output. Existing encryption settings require a
# separate migration review, including known-to-unknown key transitions.
def encryption($type):
  if $type == "aws_db_instance" then
    {storage_encrypted, kms_key_id, master_user_secret_kms_key_id}
  elif $type == "aws_instance" then
    {root_block_device: ((.root_block_device // []) | if type == "array" then map({encrypted, kms_key_id}) else . end)}
  elif $type == "aws_secretsmanager_secret" then
    {kms_key_id}
  elif $type == "aws_s3_bucket_server_side_encryption_configuration" then
    {rule}
  elif $type == "aws_sns_topic" then
    {kms_master_key_id}
  else {} end;

[
  .resource_changes[]?
  | select(.mode == "managed" and .change.before != null)
  | . as $resource
  | select(
      ((.change.actions | index("delete")) != null) or
      (
        ((.change.actions | index("update")) != null) and
        (
          ((.change.before | encryption($resource.type)) != (.change.after | encryption($resource.type))) or
          ([.change.after_unknown | encryption($resource.type) | .. | select(. == true)] | length > 0)
        )
      )
    )
  | .address
]
