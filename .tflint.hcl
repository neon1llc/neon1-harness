# .tflint.hcl - TFLint settings for the Terraform in this repository.

# Bundled Terraform rules only, so lint needs no plugin downloads
plugin "terraform" {
  enabled = true
  preset  = "recommended"
}
